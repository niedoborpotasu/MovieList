const USERS_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.users) || 'http://localhost:5131/api/users';

let settingsMsgTimeout = null;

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
                if (pane.id === targetTabId) {
                    pane.classList.add('active');
                } else {
                    pane.classList.remove('active');
                }
            }
        });
    }
}

function applyUserPhotos(user) {
    if (!user) return;
    const profileAvatar = document.getElementById('profileAvatar');
    const avatarPreview = document.getElementById('avatarPreview');
    const profileBanner = document.getElementById('profileBanner');
    const bannerPreview = document.getElementById('bannerPreview');

    const avatarUrl = (user && user.avatarUrl) ? user.avatarUrl : 'img/user_pfp.png';
    const bannerUrl = (user && user.bannerUrl) ? user.bannerUrl : 'img/banner.png';

    if (profileAvatar) profileAvatar.src = avatarUrl;
    if (avatarPreview) avatarPreview.src = avatarUrl;
    if (profileBanner) profileBanner.src = bannerUrl;
    if (bannerPreview) bannerPreview.src = bannerUrl;
}

function applyUserData(user) {
    if (!user) return;
    const profileUsername = document.getElementById('profileUsername');
    const profileBio = document.getElementById('profileBio');
    const usernameInput = document.getElementById('settingsUsername');
    const bioInput = document.getElementById('settingsBio');
    const emailInput = document.getElementById('settingsEmail');

    if (profileUsername) profileUsername.textContent = user.username || '';
    if (profileBio) profileBio.textContent = user.bio || '';
    if (usernameInput) usernameInput.value = user.username || '';
    if (bioInput) bioInput.value = user.bio || '';
    if (emailInput) emailInput.value = user.email || '';

    applyUserPhotos(user);
}

async function refreshUserData(user) {
    const current = typeof getCurrentUser === 'function' ? getCurrentUser() : user;
    if (!current || !current.id) return;
    try {
        const response = await authFetch(`${USERS_API_URL}/${current.id}`);
        if (response.ok) {
            const latest = await response.json();
            if (typeof setCurrentUser === 'function') {
                setCurrentUser(latest);
            }
            applyUserData(latest);
        }
    } catch {
    }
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
                if (typeof setCurrentUser === 'function') {
                    setCurrentUser(updatedUser);
                }
                currentUser = updatedUser;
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
                if (typeof setCurrentUser === 'function') {
                    setCurrentUser(updatedUser);
                }
                currentUser = updatedUser;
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

    if (settingsForm) {
        settingsForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const current = typeof getCurrentUser === 'function' ? getCurrentUser() : user;
            if (!current || !current.id) return;

            const usernameInput = document.getElementById('settingsUsername');
            const bioInput = document.getElementById('settingsBio');
            const emailInput = document.getElementById('settingsEmail');
            const saveBtn = settingsForm.querySelector('.settings-save-btn');

            const updatedUsername = usernameInput ? usernameInput.value.trim() : '';
            const updatedBio = bioInput ? bioInput.value.trim() : '';
            const updatedEmail = emailInput ? emailInput.value.trim() : '';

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
                        email: updatedEmail
                    })
                });

                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(errText || 'Failed to update profile.');
                }

                const updatedUser = await response.json();
                if (typeof setCurrentUser === 'function') {
                    setCurrentUser(updatedUser);
                }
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
        logoutBtn.addEventListener('click', () => {
            if (typeof logoutUser === 'function') {
                logoutUser();
            }
        });
    }

    initPhotoUploads(user);
    refreshUserData(user);
}

document.addEventListener('DOMContentLoaded', () => {
    let user = null;
    if (typeof requireAuth === 'function') {
        user = requireAuth();
        if (!user) return;
    } else if (typeof getCurrentUser === 'function') {
        user = getCurrentUser();
    }
    initUserTabs();
    initUserSettings(user);
});
