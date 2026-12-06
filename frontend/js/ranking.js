const RANKING_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.ranking) || 'http://localhost:5131/api/ranking';
const MAX_REVIEW_LENGTH = 200;
let currentEditingCard = null;

function updateReviewCounter() {
    const input = document.getElementById('modalReviewInput');
    const counter = document.getElementById('modalReviewCounter');
    if (!input || !counter) return;
    counter.textContent = `${input.value.length} / ${MAX_REVIEW_LENGTH}`;
}

function showGridMessage(grid, text) {
    grid.replaceChildren();
    const p = document.createElement('p');
    p.className = 'ranking-message';
    p.textContent = text;
    grid.appendChild(p);
}

function applyRankingFilters() {
    const checkboxes = document.querySelectorAll('.status-filters input[name="status"]');
    const checkedValues = [];

    for (const cb of checkboxes) {
        const label = cb.parentElement;
        if (cb.checked) {
            checkedValues.push(cb.value.toLowerCase());
            if (label) {
                label.classList.add('active');
            }
        } else {
            if (label) {
                label.classList.remove('active');
            }
        }
    }

    const searchInput = document.getElementById('rankingSearch');
    const searchVal = searchInput ? searchInput.value.toLowerCase().trim() : '';

    const ratingSelect = document.getElementById('rankingRatingFilter');
    const ratingVal = ratingSelect && ratingSelect.value ? parseInt(ratingSelect.value, 10) : null;

    const sortSelect = document.getElementById('rankingSort');
    const sortVal = sortSelect ? sortSelect.value : '';

    const typeSelect = document.getElementById('rankingTypeFilter');
    const typeVal = typeSelect ? typeSelect.value.toLowerCase().trim() : '';

    const grid = document.querySelector('.user-movies-grid');
    const cards = Array.from(document.querySelectorAll('.user-movies-grid .user-movie-card'));

    for (const card of cards) {
        const tag = card.querySelector('.movie-status-tag');
        const cardStatus = tag ? tag.textContent.toLowerCase().trim() : '';

        const titleEl = card.querySelector('h3');
        const title = titleEl ? titleEl.textContent.toLowerCase().trim() : '';

        const ratingEl = card.querySelector('.movie-rating-badge strong');
        const ratingNum = ratingEl ? parseFloat(ratingEl.textContent.split('/')[0].trim()) : 0;

        const cardType = (card.dataset.mediaType || 'movie').toLowerCase().trim();

        const normalizedStatus = cardStatus.replace(/\s+/g, '-');
        const statusMatches = checkedValues.length === 0 || checkedValues.includes(cardStatus) || checkedValues.includes(normalizedStatus);
        const searchMatches = !searchVal || title.includes(searchVal);
        const ratingMatches = ratingVal === null || (ratingVal === 10 ? ratingNum >= 10 : ratingNum >= ratingVal);
        const typeMatches = !typeVal || cardType === typeVal;

        const isVisible = statusMatches && searchMatches && ratingMatches && typeMatches;
        card.classList.toggle('is-hidden', !isVisible);
    }

    if (sortVal && grid) {
        cards.sort((a, b) => {
            const ratingTextA = a.querySelector('.movie-rating-badge strong') ? a.querySelector('.movie-rating-badge strong').textContent : '0';
            const ratingTextB = b.querySelector('.movie-rating-badge strong') ? b.querySelector('.movie-rating-badge strong').textContent : '0';
            const numA = parseFloat(ratingTextA.split('/')[0].trim()) || 0;
            const numB = parseFloat(ratingTextB.split('/')[0].trim()) || 0;

            const titleA = a.querySelector('h3') ? a.querySelector('h3').textContent.toLowerCase().trim() : '';
            const titleB = b.querySelector('h3') ? b.querySelector('h3').textContent.toLowerCase().trim() : '';

            if (sortVal === 'rating-desc') return numB - numA;
            if (sortVal === 'rating-asc') return numA - numB;
            if (sortVal === 'title-asc') return titleA.localeCompare(titleB);
            if (sortVal === 'title-desc') return titleB.localeCompare(titleA);
            return 0;
        });

        for (const card of cards) {
            grid.appendChild(card);
        }
    }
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
        if (e.target.closest('.edit-movie-btn') || e.target.closest('a')) {
            return;
        }
        window.location.href = detailsUrl;
    });
}

function createUserMovieCard(item) {
    const ratingDisplay = (item.rating !== null && item.rating !== undefined) ? item.rating : 'N/A';
    const template = document.getElementById('userMovieCardTemplate');
    const mediaType = item.mediaType || 'Movie';

    if (template) {
        const card = template.content.firstElementChild.cloneNode(true);
        card.dataset.rankingId = item.id;
        card.dataset.mediaType = mediaType;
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

        if (item.poster && img) {
            img.src = item.poster;
            img.alt = item.title || 'Title';
        } else if (img && placeholder) {
            img.classList.add('is-hidden');
            placeholder.classList.remove('is-hidden');
        }

        if (titleEl) titleEl.textContent = item.title || '';
        if (typeBadgeEl) typeBadgeEl.textContent = mediaType;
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

        attachCardNavigation(card, titleEl, item);
        return card;
    }

    const card = document.createElement('div');
    card.className = 'user-movie-card';
    card.dataset.rankingId = item.id;
    card.dataset.mediaType = mediaType;
    card.dataset.review = item.review || '';
    if (item.mediaItemId) card.dataset.mediaId = item.mediaItemId;

    const posterDiv = document.createElement('div');
    posterDiv.className = 'user-movie-poster';
    if (item.poster) {
        const img = document.createElement('img');
        img.src = item.poster;
        img.alt = item.title || '';
        posterDiv.appendChild(img);
    } else {
        posterDiv.textContent = 'Poster';
    }

    const infoDiv = document.createElement('div');
    infoDiv.className = 'user-movie-info';

    const h3 = document.createElement('h3');
    h3.textContent = item.title || '';

    const metaTags = document.createElement('div');
    metaTags.className = 'movie-meta-tags';

    const typeBadge = document.createElement('span');
    typeBadge.className = 'movie-type-badge';
    typeBadge.textContent = mediaType;

    const statusP = document.createElement('span');
    statusP.className = 'movie-status-tag';
    statusP.textContent = item.watchStatus || '';

    metaTags.append(typeBadge, statusP);

    const ratingBadge = document.createElement('div');
    ratingBadge.className = 'movie-rating-badge';
    ratingBadge.textContent = 'Rating: ';
    const strong = document.createElement('strong');
    strong.textContent = `${ratingDisplay}/10`;
    ratingBadge.appendChild(strong);

    infoDiv.append(h3, metaTags, ratingBadge);

    if (item.review && item.review.trim() !== '') {
        const reviewP = document.createElement('p');
        reviewP.className = 'movie-user-review';
        reviewP.textContent = `“${item.review}”`;
        infoDiv.appendChild(reviewP);
    }

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'edit-movie-btn';
    editBtn.textContent = 'Edit';

    card.append(posterDiv, infoDiv, editBtn);
    attachCardNavigation(card, h3, item);
    return card;
}

async function loadUserRanking() {
    const grid = document.querySelector('.user-movies-grid');
    if (!grid) return;

    const currentUser = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    if (!currentUser) {
        showGridMessage(grid, 'Please sign in to view your ranking.');
        return;
    }

    showGridMessage(grid, 'Loading ranking from database...');

    try {
        const response = await authFetch(RANKING_API_URL);
        if (!response.ok) {
            throw new Error('Failed to load ranking');
        }

        const items = await response.json();
        if (!items || items.length === 0) {
            showGridMessage(grid, 'Your ranking is empty. Add movies to your ranking!');
            return;
        }

        const cardElements = items.map(createUserMovieCard);
        grid.replaceChildren(...cardElements);

        const editButtons = grid.querySelectorAll('.edit-movie-btn');
        for (const btn of editButtons) {
            btn.addEventListener('click', (e) => {
                const card = e.target.closest('.user-movie-card');
                if (card) {
                    openEditModal(card);
                }
            });
        }

        applyRankingFilters();
    } catch {
        showGridMessage(grid, 'Could not connect to backend database. Please start backend with dotnet run.');
    }
}

function openEditModal(card) {
    currentEditingCard = card;

    const titleEl = card.querySelector('h3');
    const statusEl = card.querySelector('.movie-status-tag');
    const ratingEl = card.querySelector('.movie-rating-badge strong');

    const title = titleEl ? titleEl.textContent.trim() : 'Title';
    const currentStatus = statusEl ? statusEl.textContent.trim() : 'Watching';
    const ratingText = ratingEl ? ratingEl.textContent.trim() : '10/10';
    const numericRating = ratingText.split('/')[0].trim();
    const currentReview = card.dataset.review || '';

    const modal = document.querySelector('.movie-modal');
    const modalTitle = modal ? modal.querySelector('h3') : null;
    const modalStatusSelect = modal ? modal.querySelector('#modalStatusSelect, .modal-field select') : null;
    const modalRatingInput = modal ? modal.querySelector('#modalRatingInput, .modal-input-text') : null;
    const modalReviewInput = modal ? modal.querySelector('#modalReviewInput') : null;
    const modalBackdrop = document.querySelector('.movie-modal-backdrop');

    if (modalTitle) {
        modalTitle.textContent = `Edit: ${title}`;
    }
    if (modalRatingInput) {
        modalRatingInput.type = 'number';
        modalRatingInput.step = '0.1';
        modalRatingInput.min = '1';
        modalRatingInput.max = '10';
        modalRatingInput.value = numericRating === 'N/A' ? '' : numericRating;
    }
    if (modalReviewInput) {
        modalReviewInput.value = currentReview.slice(0, MAX_REVIEW_LENGTH);
        updateReviewCounter();
    }

    if (modalStatusSelect) {
        for (const option of modalStatusSelect.options) {
            if (option.text.toLowerCase() === currentStatus.toLowerCase() || option.value.toLowerCase() === currentStatus.toLowerCase()) {
                option.selected = true;
                break;
            }
        }
    }

    if (modalBackdrop) {
        modalBackdrop.classList.add('is-open');
    }
}

function closeModal() {
    const modalBackdrop = document.querySelector('.movie-modal-backdrop');
    if (modalBackdrop) {
        modalBackdrop.classList.remove('is-open');
    }
    currentEditingCard = null;
}

async function saveModalChanges() {
    if (!currentEditingCard) {
        closeModal();
        return;
    }

    const rankingId = currentEditingCard.getAttribute('data-ranking-id');
    const modal = document.querySelector('.movie-modal');
    const modalStatusSelect = modal ? modal.querySelector('#modalStatusSelect, .modal-field select') : null;
    const modalRatingInput = modal ? modal.querySelector('#modalRatingInput, .modal-input-text') : null;
    const modalReviewInput = modal ? modal.querySelector('#modalReviewInput') : null;

    const newStatus = modalStatusSelect ? modalStatusSelect.value : 'Watching';
    const rawRating = modalRatingInput ? modalRatingInput.value.trim() : '';
    let newRating = null;
    if (rawRating !== '') {
        newRating = parseFloat(rawRating);
        if (isNaN(newRating) || newRating < 1) newRating = 1;
        if (newRating > 10) newRating = 10;
        newRating = Math.round(newRating * 10) / 10;
    }
    const newReview = modalReviewInput ? modalReviewInput.value.trim().slice(0, MAX_REVIEW_LENGTH) : '';

    if (rankingId) {
        try {
            await authFetch(`${RANKING_API_URL}/${rankingId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    watchStatus: newStatus,
                    rating: newRating,
                    review: newReview || null
                })
            });
        } catch {
        }
    }

    currentEditingCard.dataset.review = newReview;

    const statusTag = currentEditingCard.querySelector('.movie-status-tag');
    if (statusTag) {
        statusTag.textContent = newStatus;
    }

    const ratingBadge = currentEditingCard.querySelector('.movie-rating-badge strong');
    if (ratingBadge) {
        ratingBadge.textContent = newRating !== null ? `${newRating}/10` : 'N/A/10';
    }

    const reviewEl = currentEditingCard.querySelector('.movie-user-review');
    if (reviewEl) {
        if (newReview) {
            reviewEl.textContent = `“${newReview}”`;
            reviewEl.classList.remove('is-hidden');
        } else {
            reviewEl.classList.add('is-hidden');
        }
    }

    closeModal();
    applyRankingFilters();
}

async function deleteModalItem() {
    if (!currentEditingCard) {
        closeModal();
        return;
    }

    const rankingId = currentEditingCard.getAttribute('data-ranking-id');
    if (!rankingId) {
        closeModal();
        return;
    }

    if (!confirm('Are you sure you want to remove this title from your ranking?')) {
        return;
    }

    try {
        await authFetch(`${RANKING_API_URL}/${rankingId}`, {
            method: 'DELETE'
        });
    } catch {
    }

    currentEditingCard.remove();
    closeModal();
    applyRankingFilters();

    const grid = document.querySelector('.user-movies-grid');
    if (grid && grid.querySelectorAll('.user-movie-card').length === 0) {
        showGridMessage(grid, 'Your ranking is empty. Add movies or series to your ranking!');
    }
}

function initRankingPage() {
    const modalBackdrop = document.querySelector('.movie-modal-backdrop');
    const statusCheckboxes = document.querySelectorAll('.status-filters input[name="status"]');

    for (const cb of statusCheckboxes) {
        cb.addEventListener('change', applyRankingFilters);
    }

    const searchInput = document.getElementById('rankingSearch');
    if (searchInput) {
        searchInput.addEventListener('input', applyRankingFilters);
    }

    const typeSelect = document.getElementById('rankingTypeFilter');
    if (typeSelect) {
        typeSelect.addEventListener('change', applyRankingFilters);
    }

    const ratingSelect = document.getElementById('rankingRatingFilter');
    if (ratingSelect) {
        ratingSelect.addEventListener('change', applyRankingFilters);
    }

    const sortSelect = document.getElementById('rankingSort');
    if (sortSelect) {
        sortSelect.addEventListener('change', applyRankingFilters);
    }

    if (modalBackdrop) {
        const modalSaveBtn = modalBackdrop.querySelector('#modalSaveBtn, .modal-save-btn');
        if (modalSaveBtn) {
            modalSaveBtn.addEventListener('click', saveModalChanges);
        }

        const modalDeleteBtn = modalBackdrop.querySelector('#modalDeleteBtn, .modal-delete-btn');
        if (modalDeleteBtn) {
            modalDeleteBtn.addEventListener('click', deleteModalItem);
        }

        const modalCloseBtn = modalBackdrop.querySelector('#modalCloseBtn, .modal-close-btn');
        if (modalCloseBtn) {
            modalCloseBtn.addEventListener('click', closeModal);
        }

        const modalReviewInput = modalBackdrop.querySelector('#modalReviewInput');
        if (modalReviewInput) {
            modalReviewInput.addEventListener('input', updateReviewCounter);
        }

        modalBackdrop.addEventListener('click', (e) => {
            if (e.target === modalBackdrop) {
                closeModal();
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeModal();
            }
        });
    }

    loadUserRanking();
}

document.addEventListener('DOMContentLoaded', () => {
    initRankingPage();
});
