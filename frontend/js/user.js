import { API_ENDPOINTS } from './config.js';
import { getCurrentUser, setCurrentUser, logoutUser, requireAuth, authFetch } from './auth.js';
import './header.js';
import { getRequestedProfileId, isViewingOtherProfile, loadExternalRanking } from './ranking.js';
import { showConfirmModal } from './confirm-modal.js';
import { startBannerRotation } from './banners.js';

const USERS_API_URL = API_ENDPOINTS.users;
const FRIENDS_API_URL = API_ENDPOINTS.friends;

let settingsMsgTimeout = null;
let profileBannerRotator = null;
let hasLocalBannerPreview = false;

function formatVisibilityLabel(visibility) {
    switch (visibility) {
        case 'Private': return 'Private ranking';
        case 'Public': return 'Public ranking';
        default: return 'Friends-only ranking';
    }
}

function showSettingsStatus(msgElement, text, isError) {
    if (!msgElement) return;
    clearTimeout(settingsMsgTimeout);
    msgElement.textContent = text;
    msgElement.className = `photo-status-msg mt-sm is-visible ${isError ? 'error' : 'success'}`;
}

function hideSettingsStatus(msgElement, delayMs = 3000) {
    if (!msgElement) return;
    clearTimeout(settingsMsgTimeout);
    settingsMsgTimeout = setTimeout(() => {
        msgElement.classList.remove('is-visible');
    }, delayMs);
}

function initUserTabs() {
    const tabButtons = document.querySelectorAll('.profile-tab-btn');
    const tabPanes = document.querySelectorAll('.profile-tab-pane');

    for (const btn of tabButtons) {
        btn.addEventListener('click', () => {
            const targetTabId = btn.getAttribute('data-tab');

            for (const b of tabButtons) {
                b.classList.remove('active');
            }
            btn.classList.add('active');

            for (const pane of tabPanes) {
                pane.classList.toggle('active', pane.id === targetTabId);
            }
        });
    }
}

function applyUserPhotos(user) {
    if (!user) return;
    const profileAvatar = document.getElementById('profileAvatar');
    const avatarPreview = document.getElementById('avatarPreview');
    const profileBanner = document.getElementById('profileBanner');
    const profileNextBannerBtn = document.getElementById('profileNextBannerBtn');
    const bannerPreview = document.getElementById('bannerPreview');

    const avatarUrl = user.avatarUrl || 'img/user_pfp.png';

    if (profileAvatar) profileAvatar.src = avatarUrl;
    if (avatarPreview) avatarPreview.src = avatarUrl;

    if (profileBannerRotator) {
        profileBannerRotator.stop();
        profileBannerRotator = null;
    }

    if (user.bannerUrl) {
        if (profileNextBannerBtn) profileNextBannerBtn.classList.add('is-hidden');
        if (profileBanner) {
            profileBanner.src = user.bannerUrl;
            profileBanner.classList.remove('is-loading', 'is-fading');
        }
        if (bannerPreview && !hasLocalBannerPreview) {
            bannerPreview.src = user.bannerUrl;
        }
    } else if (profileBanner) {
        profileBannerRotator = startBannerRotation(profileBanner, {
            intervalMs: 60000,
            nextButton: profileNextBannerBtn,
            onBannerChange: (src) => {
                if (bannerPreview && !hasLocalBannerPreview) {
                    bannerPreview.src = src;
                }
            }
        });
    }
}

function updateBioCounter() {
    const bioInput = document.getElementById('settingsBio');
    const counter = document.getElementById('settingsBioCounter');
    if (bioInput && counter) {
        counter.textContent = `${bioInput.value.length} / 160`;
    }
}

function hasUnsavedSettingsChanges(savedUser) {
    if (!savedUser) return false;
    const usernameInput = document.getElementById('settingsUsername');
    const bioInput = document.getElementById('settingsBio');
    const emailInput = document.getElementById('settingsEmail');
    const visibilitySelect = document.getElementById('settingsRankingVisibility');
    const friendsVisibilitySelect = document.getElementById('settingsFriendsListVisibility');
    const discoverableSelect = document.getElementById('settingsIsDiscoverable');

    if (usernameInput && usernameInput.value !== (savedUser.username || '')) return true;
    if (bioInput && bioInput.value !== (savedUser.bio || '')) return true;
    if (emailInput && emailInput.value !== (savedUser.email || '')) return true;
    if (visibilitySelect && visibilitySelect.value !== (savedUser.rankingVisibility || 'FriendsOnly')) return true;
    if (friendsVisibilitySelect && friendsVisibilitySelect.value !== (savedUser.friendsListVisibility || 'FriendsOnly')) return true;
    const savedDiscoverable = savedUser.isDiscoverable === false ? 'false' : 'true';
    if (discoverableSelect && discoverableSelect.value !== savedDiscoverable) return true;
    return false;
}

function syncResetButtonState(savedUser) {
    const resetBtn = document.getElementById('resetSettingsBtn');
    if (resetBtn) {
        resetBtn.disabled = !hasUnsavedSettingsChanges(savedUser);
    }
}

function applyUserData(user) {
    if (!user) return;
    const profileUsername = document.getElementById('profileUsername');
    const profileBio = document.getElementById('profileBio');
    const usernameInput = document.getElementById('settingsUsername');
    const bioInput = document.getElementById('settingsBio');
    const emailInput = document.getElementById('settingsEmail');
    const visibilitySelect = document.getElementById('settingsRankingVisibility');
    const friendsVisibilitySelect = document.getElementById('settingsFriendsListVisibility');
    const discoverableSelect = document.getElementById('settingsIsDiscoverable');

    if (profileUsername) profileUsername.textContent = user.username || '';
    if (profileBio) profileBio.textContent = user.bio || '';
    if (usernameInput) usernameInput.value = user.username || '';
    if (bioInput) bioInput.value = user.bio || '';
    if (emailInput) emailInput.value = user.email || '';
    if (visibilitySelect) visibilitySelect.value = user.rankingVisibility || 'FriendsOnly';
    if (friendsVisibilitySelect) friendsVisibilitySelect.value = user.friendsListVisibility || 'FriendsOnly';
    if (discoverableSelect) discoverableSelect.value = user.isDiscoverable === false ? 'false' : 'true';

    updateBioCounter();
    syncResetButtonState(user);
    applyUserPhotos(user);
}

async function refreshUserData(user) {
    const current = getCurrentUser() || user;
    if (!current || !current.id) return;
    try {
        const response = await authFetch(`${USERS_API_URL}/${current.id}`);
        if (response.ok) {
            const latest = await response.json();
            setCurrentUser(latest);
            applyUserData(latest);
        }
    } catch {
        // Keep cached session user on temporary network error.
    }
}

async function loadProfileFriends() {
    const grid = document.getElementById('profileFriendsGrid');
    const countEl = document.getElementById('profileFriendsCount');
    if (!grid) return;

    try {
        const res = await authFetch(FRIENDS_API_URL);
        if (!res.ok) throw new Error('Failed to load friends');
        const friends = await res.json();

        if (countEl) countEl.textContent = String(friends.length);
        grid.replaceChildren();

        if (friends.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'ranking-message';
            empty.textContent = 'No friends yet. Use "Find more friends" to connect with others!';
            grid.appendChild(empty);
            return;
        }

        for (const friend of friends) {
            const card = document.createElement('div');
            card.className = 'friend-card';

            const img = document.createElement('img');
            img.src = friend.avatarUrl || 'img/user_pfp.png';
            img.className = 'friend-avatar';
            img.alt = friend.username;

            const info = document.createElement('div');
            info.className = 'friend-info';

            const name = document.createElement('h3');
            name.className = 'friend-name';
            name.textContent = friend.username;

            const status = document.createElement('p');
            status.className = 'friend-status';
            status.textContent = formatVisibilityLabel(friend.rankingVisibility);

            const shared = document.createElement('span');
            shared.className = 'friend-shared';
            shared.textContent = friend.canViewRanking
                ? `${friend.mutualTitlesCount} mutual titles • ${friend.totalTitlesCount} total`
                : 'Ranking hidden';

            info.append(name, status, shared);

            const actions = document.createElement('div');
            actions.className = 'friend-actions';

            const link = document.createElement('a');
            link.href = `user.html?id=${encodeURIComponent(friend.userId)}`;
            link.className = 'friend-action-btn';
            link.textContent = 'Show Profile';

            actions.appendChild(link);
            card.append(img, info, actions);
            grid.appendChild(card);
        }
    } catch {
        grid.replaceChildren();
        const err = document.createElement('p');
        err.className = 'ranking-message';
        err.textContent = 'Unable to load friends right now.';
        grid.appendChild(err);
    }
}

function renderExternalMetaBar(profile, reloadProfile) {
    const metaBar = document.getElementById('profileMetaBar');
    if (!metaBar) return;

    metaBar.replaceChildren();
    metaBar.classList.remove('is-hidden');

    const visibilityBadge = document.createElement('span');
    visibilityBadge.className = 'profile-visibility-badge';
    visibilityBadge.textContent = formatVisibilityLabel(profile.rankingVisibility);
    metaBar.appendChild(visibilityBadge);

    if (profile.canViewRanking && profile.mutualTitlesCount > 0) {
        const mutualBadge = document.createElement('span');
        mutualBadge.className = 'profile-visibility-badge is-mutual';
        mutualBadge.textContent = `${profile.mutualTitlesCount} mutual titles`;
        metaBar.appendChild(mutualBadge);
    }

    const createBtn = (label, className, handler) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        btn.textContent = label;
        btn.addEventListener('click', handler);
        return btn;
    };

    if (profile.relationshipStatus === 'Friends') {
        metaBar.appendChild(createBtn('Remove Friend', 'btn-danger', async () => {
            const confirmed = await showConfirmModal({
                title: 'Remove friend',
                message: `Are you sure you want to remove ${profile.username} from your friends?`,
                confirmText: 'Remove',
                danger: true
            });
            if (!confirmed) return;
            const res = await authFetch(`${FRIENDS_API_URL}/${profile.friendshipId}`, { method: 'DELETE' });
            if (res.ok) await reloadProfile();
        }));
    } else if (profile.relationshipStatus === 'PendingSent') {
        metaBar.appendChild(createBtn('Cancel Request', 'btn-secondary', async () => {
            const res = await authFetch(`${FRIENDS_API_URL}/${profile.friendshipId}`, { method: 'DELETE' });
            if (res.ok) await reloadProfile();
        }));
    } else if (profile.relationshipStatus === 'PendingReceived') {
        metaBar.appendChild(createBtn('Accept Friend Request', 'btn-accent', async () => {
            const res = await authFetch(`${FRIENDS_API_URL}/accept/${profile.friendshipId}`, { method: 'POST' });
            if (res.ok) await reloadProfile();
        }));
    } else if (profile.isDiscoverable !== false) {
        metaBar.appendChild(createBtn('Add Friend', 'btn-accent', async () => {
            const res = await authFetch(`${FRIENDS_API_URL}/request/${profile.userId}`, { method: 'POST' });
            if (res.ok) await reloadProfile();
        }));
    } else {
        const closedBadge = document.createElement('span');
        closedBadge.className = 'profile-visibility-badge';
        closedBadge.textContent = 'Not accepting friend requests';
        metaBar.appendChild(closedBadge);
    }
}

function renderExternalFriends(profile) {
    const grid = document.getElementById('profileFriendsGrid');
    const countEl = document.getElementById('profileFriendsCount');
    if (!grid) return;

    grid.replaceChildren();

    if (!profile.canViewFriends) {
        if (countEl) countEl.textContent = 'Hidden';
        const msg = document.createElement('p');
        msg.className = 'ranking-message';
        msg.textContent = profile.friendsListVisibility === 'Private'
            ? `${profile.username}'s friends list is private.`
            : `${profile.username}'s friends list is visible to friends only.`;
        grid.appendChild(msg);
        return;
    }

    const friends = Array.isArray(profile.friends) ? profile.friends : [];
    if (countEl) countEl.textContent = String(friends.length);

    if (friends.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'ranking-message';
        empty.textContent = `${profile.username} has no friends yet.`;
        grid.appendChild(empty);
        return;
    }

    const me = getCurrentUser();
    for (const friend of friends) {
        const card = document.createElement('div');
        card.className = 'friend-card';

        const img = document.createElement('img');
        img.src = friend.avatarUrl || 'img/user_pfp.png';
        img.className = 'friend-avatar';
        img.alt = friend.username;

        const info = document.createElement('div');
        info.className = 'friend-info';

        const name = document.createElement('h3');
        name.className = 'friend-name';
        name.textContent = friend.username;

        const bio = document.createElement('p');
        bio.className = 'friend-status';
        bio.textContent = friend.bio && friend.bio.trim() ? friend.bio : 'No bio yet.';

        info.append(name, bio);

        const actions = document.createElement('div');
        actions.className = 'friend-actions';

        const isMe = me && friend.userId === me.id;
        const link = document.createElement('a');
        link.href = isMe ? 'user.html' : `user.html?id=${encodeURIComponent(friend.userId)}`;
        link.className = 'friend-action-btn';
        link.textContent = isMe ? 'Your Profile' : 'Show Profile';

        actions.appendChild(link);
        card.append(img, info, actions);
        grid.appendChild(card);
    }
}

async function initOtherUserProfile(targetUserId) {
    initUserTabs();

    const tabRankingBtn = document.getElementById('tabRankingBtn');
    const tabSettingsBtn = document.getElementById('tabSettingsBtn');
    const tabSettingsPane = document.getElementById('tab-settings');
    const findMoreFriendsBtn = document.getElementById('findMoreFriendsBtn');

    if (tabRankingBtn) tabRankingBtn.textContent = 'Ranking';
    if (tabSettingsBtn) tabSettingsBtn.classList.add('is-hidden');
    if (tabSettingsPane) tabSettingsPane.classList.add('is-hidden');
    if (findMoreFriendsBtn) findMoreFriendsBtn.classList.add('is-hidden');

    async function loadProfile() {
        try {
            const res = await authFetch(`${FRIENDS_API_URL}/${targetUserId}/profile`);
            if (!res.ok) {
                throw new Error('User not found.');
            }
            const profile = await res.json();
            document.title = `${profile.username} - MovieList`;

            const profileUsername = document.getElementById('profileUsername');
            const profileBio = document.getElementById('profileBio');
            if (profileUsername) profileUsername.textContent = profile.username;
            if (profileBio) profileBio.textContent = profile.bio || '';

            applyUserPhotos(profile);
            renderExternalMetaBar(profile, loadProfile);
            loadExternalRanking({
                items: profile.ranking,
                canView: profile.canViewRanking,
                visibility: profile.rankingVisibility,
                username: profile.username
            });
            renderExternalFriends(profile);
        } catch {
            const profileUsername = document.getElementById('profileUsername');
            if (profileUsername) profileUsername.textContent = 'User not found';
            loadExternalRanking({
                items: [],
                canView: false,
                visibility: 'Private',
                username: 'This user'
            });
            renderExternalFriends({
                username: 'This user',
                canViewFriends: false,
                friendsListVisibility: 'Private',
                friends: []
            });
        }
    }

    await loadProfile();
}

function initPhotoUploads(initialUser) {
    let currentUser = initialUser;
    if (!currentUser || !currentUser.id) return;

    const avatarFileInput = document.getElementById('avatarFileInput');
    const avatarFileName = document.getElementById('avatarFileName');
    const uploadAvatarBtn = document.getElementById('uploadAvatarBtn');
    const avatarPreview = document.getElementById('avatarPreview');
    const avatarStatus = document.getElementById('avatarUploadStatus');
    let selectedAvatarFile = null;
    let avatarPreviewObjectUrl = null;

    if (avatarFileInput && uploadAvatarBtn) {
        avatarFileInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                selectedAvatarFile = file;
                if (avatarFileName) avatarFileName.textContent = file.name;
                if (avatarPreviewObjectUrl) {
                    URL.revokeObjectURL(avatarPreviewObjectUrl);
                }
                avatarPreviewObjectUrl = URL.createObjectURL(file);
                if (avatarPreview) avatarPreview.src = avatarPreviewObjectUrl;
                uploadAvatarBtn.disabled = false;
                if (avatarStatus) {
                    avatarStatus.textContent = '';
                    avatarStatus.className = 'photo-status-msg';
                }
            }
        });

        uploadAvatarBtn.addEventListener('click', async () => {
            if (!selectedAvatarFile) return;

            uploadAvatarBtn.disabled = true;
            const originalText = uploadAvatarBtn.textContent;
            uploadAvatarBtn.textContent = 'Uploading...';

            if (avatarStatus) {
                avatarStatus.textContent = 'Uploading to Cloudinary...';
                avatarStatus.className = 'photo-status-msg is-visible info';
            }

            const formData = new FormData();
            formData.append('file', selectedAvatarFile);

            try {
                const response = await authFetch(`${USERS_API_URL}/${currentUser.id}/avatar`, {
                    method: 'POST',
                    body: formData
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(errorText || 'Failed to upload avatar.');
                }

                const updatedUser = await response.json();
                setCurrentUser(updatedUser);
                currentUser = updatedUser;
                hasLocalBannerPreview = false;
                applyUserPhotos(updatedUser);

                const userLogo = document.querySelector('.user-logo');
                if (userLogo && updatedUser.avatarUrl) {
                    userLogo.src = updatedUser.avatarUrl;
                }

                if (avatarStatus) {
                    avatarStatus.textContent = 'Avatar uploaded successfully!';
                    avatarStatus.className = 'photo-status-msg is-visible success';
                }
            } catch (err) {
                if (avatarStatus) {
                    avatarStatus.textContent = err.message || 'Upload failed.';
                    avatarStatus.className = 'photo-status-msg is-visible error';
                }
                uploadAvatarBtn.disabled = false;
            } finally {
                uploadAvatarBtn.textContent = originalText;
            }
        });
    }

    const bannerFileInput = document.getElementById('bannerFileInput');
    const bannerFileName = document.getElementById('bannerFileName');
    const uploadBannerBtn = document.getElementById('uploadBannerBtn');
    const bannerPreview = document.getElementById('bannerPreview');
    const bannerStatus = document.getElementById('bannerUploadStatus');
    let selectedBannerFile = null;
    let bannerPreviewObjectUrl = null;

    if (bannerFileInput && uploadBannerBtn) {
        bannerFileInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                selectedBannerFile = file;
                if (bannerFileName) bannerFileName.textContent = file.name;
                if (bannerPreviewObjectUrl) {
                    URL.revokeObjectURL(bannerPreviewObjectUrl);
                }
                bannerPreviewObjectUrl = URL.createObjectURL(file);
                hasLocalBannerPreview = true;
                if (bannerPreview) bannerPreview.src = bannerPreviewObjectUrl;
                uploadBannerBtn.disabled = false;
                if (bannerStatus) {
                    bannerStatus.textContent = '';
                    bannerStatus.className = 'photo-status-msg';
                }
            }
        });

        uploadBannerBtn.addEventListener('click', async () => {
            if (!selectedBannerFile) return;

            uploadBannerBtn.disabled = true;
            const originalText = uploadBannerBtn.textContent;
            uploadBannerBtn.textContent = 'Uploading...';

            if (bannerStatus) {
                bannerStatus.textContent = 'Uploading to Cloudinary...';
                bannerStatus.className = 'photo-status-msg is-visible info';
            }

            const formData = new FormData();
            formData.append('file', selectedBannerFile);

            try {
                const response = await authFetch(`${USERS_API_URL}/${currentUser.id}/banner`, {
                    method: 'POST',
                    body: formData
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(errorText || 'Failed to upload banner.');
                }

                const updatedUser = await response.json();
                setCurrentUser(updatedUser);
                currentUser = updatedUser;
                hasLocalBannerPreview = false;
                applyUserPhotos(updatedUser);

                if (bannerStatus) {
                    bannerStatus.textContent = 'Banner uploaded successfully!';
                    bannerStatus.className = 'photo-status-msg is-visible success';
                }
            } catch (err) {
                if (bannerStatus) {
                    bannerStatus.textContent = err.message || 'Upload failed.';
                    bannerStatus.className = 'photo-status-msg is-visible error';
                }
                uploadBannerBtn.disabled = false;
            } finally {
                uploadBannerBtn.textContent = originalText;
            }
        });
    }

    window.addEventListener('beforeunload', () => {
        if (avatarPreviewObjectUrl) URL.revokeObjectURL(avatarPreviewObjectUrl);
        if (bannerPreviewObjectUrl) URL.revokeObjectURL(bannerPreviewObjectUrl);
    });
}

function initUserSettings(user) {
    if (user) {
        applyUserData(user);
    }

    const settingsForm = document.getElementById('profileSettingsForm');
    const statusMsg = document.getElementById('settingsStatusMsg');
    const resetBtn = document.getElementById('resetSettingsBtn');

    if (settingsForm) {
        const watchedIds = [
            'settingsUsername',
            'settingsBio',
            'settingsEmail',
            'settingsRankingVisibility',
            'settingsFriendsListVisibility',
            'settingsIsDiscoverable'
        ];
        for (const fieldId of watchedIds) {
            const el = document.getElementById(fieldId);
            if (!el) continue;
            const handleChange = () => {
                if (fieldId === 'settingsBio') updateBioCounter();
                syncResetButtonState(getCurrentUser() || user);
            };
            el.addEventListener('input', handleChange);
            el.addEventListener('change', handleChange);
        }

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                const saved = getCurrentUser() || user;
                applyUserData(saved);
                showSettingsStatus(statusMsg, 'Changes discarded.', false);
                hideSettingsStatus(statusMsg, 2000);
            });
        }

        settingsForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const current = getCurrentUser() || user;
            if (!current || !current.id) return;

            const usernameInput = document.getElementById('settingsUsername');
            const bioInput = document.getElementById('settingsBio');
            const emailInput = document.getElementById('settingsEmail');
            const visibilitySelect = document.getElementById('settingsRankingVisibility');
            const friendsVisibilitySelect = document.getElementById('settingsFriendsListVisibility');
            const discoverableSelect = document.getElementById('settingsIsDiscoverable');
            const saveBtn = settingsForm.querySelector('.settings-save-btn');

            const updatedUsername = usernameInput ? usernameInput.value.trim() : '';
            const updatedBio = bioInput ? bioInput.value.trim() : '';
            const updatedEmail = emailInput ? emailInput.value.trim() : '';
            const updatedVisibility = visibilitySelect ? visibilitySelect.value : 'FriendsOnly';
            const updatedFriendsVisibility = friendsVisibilitySelect ? friendsVisibilitySelect.value : 'FriendsOnly';
            const updatedIsDiscoverable = discoverableSelect ? discoverableSelect.value === 'true' : true;

            if (!updatedUsername) {
                showSettingsStatus(statusMsg, 'Username cannot be empty.', true);
                hideSettingsStatus(statusMsg, 3000);
                return;
            }

            const originalText = saveBtn ? saveBtn.textContent : 'Save Changes';
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';
            }

            try {
                const response = await authFetch(`${USERS_API_URL}/${current.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        username: updatedUsername,
                        bio: updatedBio,
                        email: updatedEmail,
                        rankingVisibility: updatedVisibility,
                        friendsListVisibility: updatedFriendsVisibility,
                        isDiscoverable: updatedIsDiscoverable
                    })
                });

                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(errText || 'Failed to update profile.');
                }

                const updatedUser = await response.json();
                setCurrentUser(updatedUser);
                applyUserData(updatedUser);

                showSettingsStatus(statusMsg, 'Profile updated successfully!', false);
                if (saveBtn) {
                    saveBtn.textContent = 'Saved!';
                }
            } catch (err) {
                showSettingsStatus(statusMsg, err.message || 'Error updating profile.', true);
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    setTimeout(() => {
                        saveBtn.textContent = originalText;
                        hideSettingsStatus(statusMsg, 3000);
                    }, 1500);
                }
            }
        });
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => logoutUser());
    }

    initPhotoUploads(user);
    refreshUserData(user);
}

function initUserPage() {
    const user = requireAuth();
    if (!user) return;

    if (isViewingOtherProfile()) {
        const requestedId = getRequestedProfileId();
        initOtherUserProfile(requestedId);
    } else {
        initUserTabs();
        initUserSettings(user);
        loadProfileFriends();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUserPage, { once: true });
} else {
    initUserPage();
}
