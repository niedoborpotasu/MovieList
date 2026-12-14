import { API_ENDPOINTS } from './config.js';
import { getCurrentUser, authFetch } from './auth.js';
import './header.js';
import { showConfirmModal } from './confirm-modal.js';

const RANKING_API_URL = API_ENDPOINTS.ranking;
const MAX_REVIEW_LENGTH = 200;
const CATEGORY_ORDER = [
    { key: 'Movie', label: 'Movies' },
    { key: 'Series', label: 'Series' },
    { key: 'Animated Movie', label: 'Animated Movies' },
    { key: 'Animated Series', label: 'Animated Series' },
    { key: 'Anime Movie', label: 'Anime Movies' },
    { key: 'Anime', label: 'Anime' }
];

let rankingItems = [];
let selectedCategory = '';
let currentEditingItemId = null;
let lastFocusedElement = null;
let isReadOnlyMode = false;
let lockedRankingMessage = null;

function getItemCategory(item) {
    if (item && item.category) return item.category;
    return (item && item.mediaType && item.mediaType.toLowerCase() === 'series') ? 'Series' : 'Movie';
}

function updateCategoryTabCounts() {
    const tabsEl = document.getElementById('rankingCategoryTabs');
    if (!tabsEl) return;

    const counts = new Map();
    for (const item of rankingItems) {
        const cat = getItemCategory(item);
        counts.set(cat, (counts.get(cat) || 0) + 1);
    }

    const buttons = tabsEl.querySelectorAll('.ranking-cat-btn');
    for (const btn of buttons) {
        const cat = btn.dataset.category || '';
        const countEl = btn.querySelector('.ranking-cat-count');
        const count = cat === '' ? rankingItems.length : (counts.get(cat) || 0);
        if (countEl) countEl.textContent = String(count);
        btn.classList.toggle('active', cat === selectedCategory);
    }
}

export function getRequestedProfileId() {
    const params = new URLSearchParams(window.location.search);
    const idParam = params.get('id');
    if (!idParam) return null;
    const parsed = parseInt(idParam, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function isViewingOtherProfile() {
    const requestedId = getRequestedProfileId();
    const currentUser = getCurrentUser();
    return requestedId !== null && (!currentUser || requestedId !== currentUser.id);
}

function updateReviewCounter() {
    const input = document.getElementById('modalReviewInput');
    const counter = document.getElementById('modalReviewCounter');
    if (!input || !counter) return;
    counter.textContent = `${input.value.length} / ${MAX_REVIEW_LENGTH}`;
}

function showModalError(message) {
    const errEl = document.getElementById('modalErrorMsg');
    if (!errEl) return;
    if (message) {
        errEl.textContent = message;
        errEl.classList.remove('is-hidden');
    } else {
        errEl.textContent = '';
        errEl.classList.add('is-hidden');
    }
}

function showGridMessage(grid, text) {
    grid.replaceChildren();
    const p = document.createElement('p');
    p.className = 'ranking-message';
    p.textContent = text;
    grid.appendChild(p);
}

function getDetailsUrl(item) {
    if (!item || !item.tmdbId) return null;
    const isSeries = (item.mediaType || '').toLowerCase() === 'series';
    return `${isSeries ? 'series-details.html' : 'movie-details.html'}?id=${encodeURIComponent(item.tmdbId)}`;
}

function attachCardNavigation(card, titleEl, item) {
    const detailsUrl = getDetailsUrl(item);
    if (!detailsUrl) return;

    card.dataset.tmdbId = item.tmdbId;
    card.classList.add('is-clickable');

    if (titleEl) {
        const link = document.createElement('a');
        link.href = detailsUrl;
        link.className = 'user-movie-title-link';
        link.textContent = item.title || '';
        titleEl.replaceChildren(link);
    }

    card.addEventListener('click', (e) => {
        if (e.target.closest('.edit-movie-btn') || e.target.closest('.series-breakdown-btn') || e.target.closest('a')) {
            return;
        }
        window.location.href = detailsUrl;
    });
}

function openSeriesBreakdownModal(item) {
    const backdrop = document.getElementById('seriesBreakdownBackdrop');
    const titleEl = document.getElementById('seriesBreakdownTitle');
    const bodyEl = document.getElementById('seriesBreakdownBody');
    const linkEl = document.getElementById('seriesBreakdownLink');
    const closeBtn = document.getElementById('seriesBreakdownCloseBtn');
    if (!backdrop || !bodyEl) return;

    lastFocusedElement = document.activeElement;
    if (titleEl) {
        titleEl.textContent = `${item.title || 'Series'} — Seasons & Episodes`;
    }

    if (linkEl) {
        const url = getDetailsUrl(item);
        if (url) {
            linkEl.href = url;
            linkEl.classList.remove('is-hidden');
        } else {
            linkEl.classList.add('is-hidden');
        }
    }

    const seasonRatings = Array.isArray(item.seasonRatings) ? item.seasonRatings : [];
    const episodeRatings = Array.isArray(item.episodeRatings) ? item.episodeRatings : [];

    const seasonNumbers = new Set();
    const seasonRatingMap = new Map();
    const episodesBySeason = new Map();

    for (const sr of seasonRatings) {
        seasonNumbers.add(sr.seasonNumber);
        if (sr.rating !== null && sr.rating !== undefined) {
            seasonRatingMap.set(sr.seasonNumber, sr.rating);
        }
    }

    for (const ep of episodeRatings) {
        seasonNumbers.add(ep.seasonNumber);
        if (!episodesBySeason.has(ep.seasonNumber)) {
            episodesBySeason.set(ep.seasonNumber, []);
        }
        episodesBySeason.get(ep.seasonNumber).push(ep);
    }

    bodyEl.replaceChildren();

    const sortedSeasons = Array.from(seasonNumbers).sort((a, b) => a - b);
    if (sortedSeasons.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'breakdown-empty';
        empty.textContent = 'No season or episode ratings saved yet.';
        bodyEl.appendChild(empty);
    } else {
        for (const seasonNum of sortedSeasons) {
            const block = document.createElement('div');
            block.className = 'breakdown-season-block';

            const header = document.createElement('div');
            header.className = 'breakdown-season-header';

            const seasonLabel = document.createElement('strong');
            seasonLabel.textContent = seasonNum === 0 ? 'Specials' : `Season ${seasonNum}`;
            header.appendChild(seasonLabel);

            const rating = seasonRatingMap.get(seasonNum);
            if (rating !== undefined && rating !== null) {
                const badge = document.createElement('span');
                badge.className = 'breakdown-season-rating';
                badge.textContent = `★ ${rating}/10`;
                header.appendChild(badge);
            }

            block.appendChild(header);

            const eps = (episodesBySeason.get(seasonNum) || []).sort((a, b) => a.episodeNumber - b.episodeNumber);
            if (eps.length > 0) {
                const epList = document.createElement('div');
                epList.className = 'breakdown-episodes-grid';
                for (const ep of eps) {
                    const chip = document.createElement('span');
                    chip.className = 'breakdown-ep-chip';
                    if (ep.rating !== null && ep.rating !== undefined) {
                        chip.textContent = `Ep ${ep.episodeNumber}: ★ ${ep.rating}/10`;
                        chip.classList.add('is-rated');
                    } else {
                        chip.textContent = `Ep ${ep.episodeNumber}: ✓ Watched`;
                    }
                    epList.appendChild(chip);
                }
                block.appendChild(epList);
            }

            bodyEl.appendChild(block);
        }
    }

    backdrop.classList.add('is-open');
    backdrop.setAttribute('aria-hidden', 'false');
    if (closeBtn) closeBtn.focus();
}

function closeSeriesBreakdownModal() {
    const backdrop = document.getElementById('seriesBreakdownBackdrop');
    if (backdrop) {
        backdrop.classList.remove('is-open');
        backdrop.setAttribute('aria-hidden', 'true');
    }
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
        lastFocusedElement = null;
    }
}

function createUserMovieCard(item) {
    const ratingDisplay = (item.rating !== null && item.rating !== undefined) ? item.rating : 'N/A';
    const template = document.getElementById('userMovieCardTemplate');
    const mediaType = item.mediaType || 'Movie';
    const category = getItemCategory(item);

    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.rankingId = item.id;
    card.dataset.mediaType = mediaType;
    card.dataset.category = category;
    card.dataset.review = item.review || '';
    if (item.mediaItemId) {
        card.dataset.mediaId = item.mediaItemId;
    }

    const img = card.querySelector('.user-movie-poster-img');
    const placeholder = card.querySelector('.user-movie-poster-placeholder');
    const titleEl = card.querySelector('.user-movie-info h3');
    const typeBadgeEl = card.querySelector('.movie-type-badge');
    const statusEl = card.querySelector('.movie-status-tag');
    const ratingEl = card.querySelector('.movie-rating-badge strong');
    const reviewEl = card.querySelector('.movie-user-review');
    const breakdownBtn = card.querySelector('.series-breakdown-btn');
    const editBtn = card.querySelector('.edit-movie-btn');

    if (item.poster && img) {
        img.src = item.poster;
        img.alt = item.title || 'Title';
    } else if (img && placeholder) {
        img.classList.add('is-hidden');
        placeholder.classList.remove('is-hidden');
    }

    if (titleEl) titleEl.textContent = item.title || '';
    if (typeBadgeEl) {
        typeBadgeEl.textContent = category;
        typeBadgeEl.classList.toggle('is-anime', category === 'Anime' || category === 'Anime Movie');
        typeBadgeEl.classList.toggle('is-animated', category === 'Animated Movie' || category === 'Animated Series');
    }
    if (statusEl) statusEl.textContent = item.watchStatus || '';
    if (ratingEl) ratingEl.textContent = `${ratingDisplay}/10`;

    if (reviewEl) {
        if (item.review && item.review.trim() !== '') {
            reviewEl.textContent = `“${item.review}”`;
            reviewEl.classList.remove('is-hidden');
        } else {
            reviewEl.classList.add('is-hidden');
        }
    }

    if (breakdownBtn && mediaType.toLowerCase() === 'series') {
        const seasonsCount = Array.isArray(item.seasonRatings) ? item.seasonRatings.length : 0;
        const episodesCount = Array.isArray(item.episodeRatings) ? item.episodeRatings.length : 0;
        if (seasonsCount > 0 || episodesCount > 0) {
            const parts = [];
            if (seasonsCount > 0) parts.push(`${seasonsCount} season${seasonsCount > 1 ? 's' : ''}`);
            if (episodesCount > 0) parts.push(`${episodesCount} ep${episodesCount > 1 ? 's' : ''}`);
            breakdownBtn.textContent = `Seasons & Episodes (${parts.join(' • ')})`;
            breakdownBtn.classList.remove('is-hidden');
            breakdownBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openSeriesBreakdownModal(item);
            });
        }
    }

    if (editBtn) {
        if (isReadOnlyMode) {
            editBtn.remove();
        } else {
            editBtn.addEventListener('click', () => openEditModal(item.id));
        }
    }

    attachCardNavigation(card, titleEl, item);
    return card;
}

function renderFilteredRanking() {
    const grid = document.querySelector('.user-movies-grid');
    const filterPanel = document.querySelector('.ranking-filter-panel');
    if (!grid) return;

    if (lockedRankingMessage) {
        if (filterPanel) filterPanel.classList.add('is-hidden');
        grid.classList.remove('is-grouped');
        showGridMessage(grid, lockedRankingMessage);
        return;
    }

    if (filterPanel) filterPanel.classList.remove('is-hidden');
    updateCategoryTabCounts();

    const checkboxes = document.querySelectorAll('.status-filters input[name="status"]');
    const checkedValues = [];

    for (const cb of checkboxes) {
        const label = cb.parentElement;
        if (cb.checked) {
            checkedValues.push(cb.value.toLowerCase());
            if (label) label.classList.add('active');
        } else if (label) {
            label.classList.remove('active');
        }
    }

    const groupToggle = document.getElementById('rankingGroupByCategory');
    const groupPill = groupToggle ? groupToggle.closest('.ranking-group-toggle') : null;
    if (groupToggle && groupPill) {
        const isSingleCategory = selectedCategory !== '';
        groupToggle.disabled = isSingleCategory;
        groupPill.classList.toggle('is-disabled', isSingleCategory);
        groupPill.classList.toggle('active', !isSingleCategory && groupToggle.checked);
    }

    if (rankingItems.length === 0) {
        grid.classList.remove('is-grouped');
        showGridMessage(
            grid,
            isReadOnlyMode
                ? 'This user has no titles in their ranking yet.'
                : 'Your ranking is empty. Add movies or series to your ranking!'
        );
        return;
    }

    const searchInput = document.getElementById('rankingSearch');
    const searchVal = searchInput ? searchInput.value.toLowerCase().trim() : '';

    const ratingSelect = document.getElementById('rankingRatingFilter');
    const ratingVal = ratingSelect && ratingSelect.value ? parseInt(ratingSelect.value, 10) : null;

    const sortSelect = document.getElementById('rankingSort');
    const sortVal = sortSelect ? sortSelect.value : 'rating-desc';

    const filtered = rankingItems.filter((item) => {
        const statusLower = (item.watchStatus || '').toLowerCase().trim();
        const normalizedStatus = statusLower.replace(/\s+/g, '-');
        const statusMatches = checkedValues.length === 0
            || checkedValues.includes(statusLower)
            || checkedValues.includes(normalizedStatus);

        const titleLower = (item.title || '').toLowerCase();
        const searchMatches = !searchVal || titleLower.includes(searchVal);

        const ratingNum = (item.rating !== null && item.rating !== undefined) ? Number(item.rating) : 0;
        const ratingMatches = ratingVal === null || ratingNum >= ratingVal;

        const itemCategory = getItemCategory(item);
        const categoryMatches = !selectedCategory || itemCategory === selectedCategory;

        return statusMatches && searchMatches && ratingMatches && categoryMatches;
    });

    if (sortVal) {
        filtered.sort((a, b) => {
            const hasA = a.rating !== null && a.rating !== undefined;
            const hasB = b.rating !== null && b.rating !== undefined;
            const numA = hasA ? Number(a.rating) : -1;
            const numB = hasB ? Number(b.rating) : -1;
            const titleA = (a.title || '').toLowerCase();
            const titleB = (b.title || '').toLowerCase();
            const yearA = a.year ? Number(a.year) : 0;
            const yearB = b.year ? Number(b.year) : 0;

            if (sortVal === 'rating-desc') return numB - numA || titleA.localeCompare(titleB);
            if (sortVal === 'rating-asc') {
                const ascA = hasA ? numA : 999;
                const ascB = hasB ? numB : 999;
                return ascA - ascB || titleA.localeCompare(titleB);
            }
            if (sortVal === 'title-asc') return titleA.localeCompare(titleB);
            if (sortVal === 'title-desc') return titleB.localeCompare(titleA);
            if (sortVal === 'year-desc') return yearB - yearA || titleA.localeCompare(titleB);
            if (sortVal === 'year-asc') {
                const ascYearA = yearA || 9999;
                const ascYearB = yearB || 9999;
                return ascYearA - ascYearB || titleA.localeCompare(titleB);
            }
            return 0;
        });
    }

    if (filtered.length === 0) {
        grid.classList.remove('is-grouped');
        showGridMessage(grid, 'No titles match your current filters.');
        return;
    }

    const shouldGroup = Boolean(groupToggle && groupToggle.checked && selectedCategory === '');
    if (shouldGroup) {
        grid.classList.add('is-grouped');
        const sections = [];
        for (const catDef of CATEGORY_ORDER) {
            const groupItems = filtered.filter((item) => getItemCategory(item) === catDef.key);
            if (groupItems.length === 0) continue;

            const section = document.createElement('div');
            section.className = 'ranking-category-group';

            const header = document.createElement('div');
            header.className = 'ranking-group-header';

            const title = document.createElement('h3');
            title.textContent = catDef.label;

            const countBadge = document.createElement('span');
            countBadge.className = 'ranking-group-count';
            countBadge.textContent = String(groupItems.length);

            header.append(title, countBadge);

            const groupGrid = document.createElement('div');
            groupGrid.className = 'ranking-group-grid';
            groupGrid.append(...groupItems.map(createUserMovieCard));

            section.append(header, groupGrid);
            sections.push(section);
        }
        grid.replaceChildren(...sections);
        return;
    }

    grid.classList.remove('is-grouped');
    const cards = filtered.map(createUserMovieCard);
    grid.replaceChildren(...cards);
}

export function loadExternalRanking({ items, canView, visibility, username }) {
    isReadOnlyMode = true;
    if (!canView) {
        rankingItems = [];
        lockedRankingMessage = visibility === 'Private'
            ? `${username}'s ranking is private.`
            : `${username}'s ranking is visible to friends only. Add them as a friend to see it!`;
    } else {
        lockedRankingMessage = null;
        rankingItems = Array.isArray(items) ? items : [];
    }
    renderFilteredRanking();
}

async function loadUserRanking() {
    const grid = document.querySelector('.user-movies-grid');
    if (!grid) return;

    const currentUser = getCurrentUser();
    if (!currentUser) {
        showGridMessage(grid, 'Please sign in to view your ranking.');
        return;
    }

    isReadOnlyMode = false;
    lockedRankingMessage = null;
    showGridMessage(grid, 'Loading your ranking...');

    try {
        const response = await authFetch(RANKING_API_URL);
        if (!response.ok) {
            throw new Error('Failed to load ranking');
        }

        const items = await response.json();
        rankingItems = Array.isArray(items) ? items : [];
        renderFilteredRanking();
    } catch {
        showGridMessage(grid, 'Unable to load your ranking right now. Please try again later.');
    }
}

function syncModalRatingState() {
    const modalStatusSelect = document.getElementById('modalStatusSelect');
    const modalRatingInput = document.getElementById('modalRatingInput');
    if (!modalStatusSelect || !modalRatingInput) return;

    const isToWatch = modalStatusSelect.value.trim().toLowerCase() === 'to watch';
    if (isToWatch) {
        modalRatingInput.value = '';
        modalRatingInput.disabled = true;
        modalRatingInput.placeholder = 'Not available for To Watch';
    } else {
        modalRatingInput.disabled = false;
        modalRatingInput.placeholder = '1 - 10 (optional)';
    }
}

function openEditModal(itemId) {
    if (isReadOnlyMode) return;
    const item = rankingItems.find((x) => x.id === itemId);
    if (!item) return;

    currentEditingItemId = item.id;
    lastFocusedElement = document.activeElement;
    showModalError('');

    const modal = document.querySelector('.movie-modal');
    const modalTitle = modal ? modal.querySelector('#modalTitle, h3') : null;
    const modalStatusSelect = modal ? modal.querySelector('#modalStatusSelect') : null;
    const modalRatingInput = modal ? modal.querySelector('#modalRatingInput') : null;
    const modalReviewInput = modal ? modal.querySelector('#modalReviewInput') : null;
    const modalBackdrop = document.querySelector('.movie-modal-backdrop');

    if (modalTitle) {
        modalTitle.textContent = `Edit: ${item.title || 'Title'}`;
    }

    if (modalRatingInput) {
        modalRatingInput.type = 'number';
        modalRatingInput.step = '0.1';
        modalRatingInput.min = '1';
        modalRatingInput.max = '10';
        modalRatingInput.value = (item.rating !== null && item.rating !== undefined) ? item.rating : '';
    }

    if (modalReviewInput) {
        modalReviewInput.value = (item.review || '').slice(0, MAX_REVIEW_LENGTH);
        updateReviewCounter();
    }

    if (modalStatusSelect) {
        const currentStatus = (item.watchStatus || 'Watching').toLowerCase();
        for (const option of modalStatusSelect.options) {
            if (option.text.toLowerCase() === currentStatus || option.value.toLowerCase() === currentStatus) {
                option.selected = true;
                break;
            }
        }
    }

    syncModalRatingState();

    if (modalBackdrop) {
        modalBackdrop.classList.add('is-open');
        modalBackdrop.setAttribute('aria-hidden', 'false');
    }

    if (modalStatusSelect) {
        modalStatusSelect.focus();
    }
}

function closeModal() {
    const modalBackdrop = document.querySelector('.movie-modal-backdrop');
    if (modalBackdrop) {
        modalBackdrop.classList.remove('is-open');
        modalBackdrop.setAttribute('aria-hidden', 'true');
    }
    showModalError('');
    currentEditingItemId = null;

    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
        lastFocusedElement = null;
    }
}

function setModalBusy(isBusy) {
    const saveBtn = document.getElementById('modalSaveBtn');
    const deleteBtn = document.getElementById('modalDeleteBtn');
    if (saveBtn) saveBtn.disabled = isBusy;
    if (deleteBtn) deleteBtn.disabled = isBusy;
}

async function saveModalChanges() {
    if (currentEditingItemId === null) {
        closeModal();
        return;
    }

    const modalStatusSelect = document.getElementById('modalStatusSelect');
    const modalRatingInput = document.getElementById('modalRatingInput');
    const modalReviewInput = document.getElementById('modalReviewInput');

    const newStatus = modalStatusSelect ? modalStatusSelect.value : 'Watching';
    const isToWatch = newStatus.trim().toLowerCase() === 'to watch';
    const rawRating = (!isToWatch && modalRatingInput) ? modalRatingInput.value.trim() : '';
    let newRating = null;

    if (rawRating !== '') {
        newRating = parseFloat(rawRating);
        if (isNaN(newRating) || newRating < 1 || newRating > 10) {
            showModalError('Rating must be between 1 and 10.');
            return;
        }
        newRating = Math.round(newRating * 10) / 10;
    }

    const newReview = modalReviewInput ? modalReviewInput.value.trim().slice(0, MAX_REVIEW_LENGTH) : '';

    showModalError('');
    setModalBusy(true);

    try {
        const response = await authFetch(`${RANKING_API_URL}/${currentEditingItemId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                watchStatus: newStatus,
                rating: newRating,
                review: newReview || null
            })
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(errText || 'Failed to save changes.');
        }

        const updatedItem = await response.json();
        localStorage.setItem('movielist_ranking_updated_at', String(Date.now()));
        const index = rankingItems.findIndex((x) => x.id === currentEditingItemId);
        if (index !== -1) {
            rankingItems[index] = updatedItem;
        }

        closeModal();
        renderFilteredRanking();
    } catch (err) {
        showModalError(err.message || 'Could not save changes. Please try again.');
    } finally {
        setModalBusy(false);
    }
}

async function deleteModalItem() {
    if (currentEditingItemId === null) {
        closeModal();
        return;
    }

    const item = rankingItems.find((x) => x.id === currentEditingItemId);
    const confirmed = await showConfirmModal({
        title: 'Remove from ranking',
        message: `Are you sure you want to remove "${item?.title || 'this title'}" from your ranking?`,
        confirmText: 'Remove',
        danger: true
    });
    if (!confirmed) {
        return;
    }

    showModalError('');
    setModalBusy(true);

    try {
        const response = await authFetch(`${RANKING_API_URL}/${currentEditingItemId}`, {
            method: 'DELETE'
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(errText || 'Failed to remove title from ranking.');
        }

        rankingItems = rankingItems.filter((x) => x.id !== currentEditingItemId);
        localStorage.setItem('movielist_ranking_updated_at', String(Date.now()));
        closeModal();
        renderFilteredRanking();
    } catch (err) {
        showModalError(err.message || 'Could not delete title. Please try again.');
    } finally {
        setModalBusy(false);
    }
}

function initRankingPage() {
    const modalBackdrop = document.querySelector('.movie-modal-backdrop');
    const statusCheckboxes = document.querySelectorAll('.status-filters input[name="status"]');

    for (const cb of statusCheckboxes) {
        cb.addEventListener('change', renderFilteredRanking);
    }

    const searchInput = document.getElementById('rankingSearch');
    if (searchInput) {
        searchInput.addEventListener('input', renderFilteredRanking);
    }

    const categoryTabs = document.getElementById('rankingCategoryTabs');
    if (categoryTabs) {
        const catButtons = categoryTabs.querySelectorAll('.ranking-cat-btn');
        for (const btn of catButtons) {
            btn.addEventListener('click', () => {
                selectedCategory = btn.dataset.category || '';
                renderFilteredRanking();
            });
        }
    }

    const groupToggle = document.getElementById('rankingGroupByCategory');
    if (groupToggle) {
        groupToggle.addEventListener('change', renderFilteredRanking);
    }

    const ratingSelect = document.getElementById('rankingRatingFilter');
    if (ratingSelect) {
        ratingSelect.addEventListener('change', renderFilteredRanking);
    }

    const sortSelect = document.getElementById('rankingSort');
    if (sortSelect) {
        sortSelect.addEventListener('change', renderFilteredRanking);
    }

    if (modalBackdrop) {
        const modalSaveBtn = modalBackdrop.querySelector('#modalSaveBtn');
        if (modalSaveBtn) {
            modalSaveBtn.addEventListener('click', saveModalChanges);
        }

        const modalDeleteBtn = modalBackdrop.querySelector('#modalDeleteBtn');
        if (modalDeleteBtn) {
            modalDeleteBtn.addEventListener('click', deleteModalItem);
        }

        const modalCloseBtn = modalBackdrop.querySelector('#modalCloseBtn');
        if (modalCloseBtn) {
            modalCloseBtn.addEventListener('click', closeModal);
        }

        const modalReviewInput = modalBackdrop.querySelector('#modalReviewInput');
        if (modalReviewInput) {
            modalReviewInput.addEventListener('input', updateReviewCounter);
        }

        const modalStatusSelect = modalBackdrop.querySelector('#modalStatusSelect');
        if (modalStatusSelect) {
            modalStatusSelect.addEventListener('change', syncModalRatingState);
        }

        modalBackdrop.addEventListener('click', (e) => {
            if (e.target === modalBackdrop) {
                closeModal();
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (modalBackdrop.classList.contains('is-open')) {
                    closeModal();
                }
                const breakdownBackdrop = document.getElementById('seriesBreakdownBackdrop');
                if (breakdownBackdrop && breakdownBackdrop.classList.contains('is-open')) {
                    closeSeriesBreakdownModal();
                }
            }
        });
    }

    const breakdownBackdrop = document.getElementById('seriesBreakdownBackdrop');
    if (breakdownBackdrop) {
        const closeBtn = document.getElementById('seriesBreakdownCloseBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeSeriesBreakdownModal);
        }
        breakdownBackdrop.addEventListener('click', (e) => {
            if (e.target === breakdownBackdrop) {
                closeSeriesBreakdownModal();
            }
        });
    }

    if (!isViewingOtherProfile()) {
        loadUserRanking();
    } else {
        const grid = document.querySelector('.user-movies-grid');
        if (grid) showGridMessage(grid, 'Loading ranking...');
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRankingPage, { once: true });
} else {
    initRankingPage();
}
