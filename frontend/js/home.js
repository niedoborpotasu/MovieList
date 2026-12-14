import { API_ENDPOINTS } from './config.js';
import { authFetch, getCurrentUser } from './auth.js';
import './header.js';
import { setGridStatus, createMediaCard } from './cards.js';
import { startBannerRotation } from './banners.js';

const MOVIES_API_URL = API_ENDPOINTS.movies;
const RECOMMENDATIONS_API_URL = API_ENDPOINTS.recommendations;
const RANKING_UPDATED_KEY = 'movielist_ranking_updated_at';

let homePage = 1;
let recsPage = 1;
let currentHomeFilter = 'today';
let homeAbortController = null;
let lastRecsLoadedAt = 0;

function hasPendingRankingUpdate() {
    const updatedAt = Number(localStorage.getItem(RANKING_UPDATED_KEY) || '0');
    return updatedAt > lastRecsLoadedAt;
}

function createRecommendationCard(item) {
    const isSeries = (item.mediaType || '').toLowerCase() === 'series';
    const title = item.title || (isSeries ? 'Series' : 'Movie');
    const year = item.year ? String(item.year) : 'N/A';
    const posterSrc = item.poster
        ? item.poster
        : `https://placehold.co/500x750/2D3354/D8E3ED?text=${encodeURIComponent(title)}`;

    const hasHoverScore = item.source === 'ml'
        && item.predictedRating !== null
        && item.predictedRating !== undefined;

    const card = document.createElement('a');
    card.className = `movie-card recommendation-card${hasHoverScore ? ' has-ml-badge' : ''}`;
    card.href = `${isSeries ? 'series-details.html' : 'movie-details.html'}?id=${encodeURIComponent(item.tmdbId)}`;
    card.dataset.id = item.tmdbId;

    const img = document.createElement('img');
    img.src = posterSrc;
    img.alt = title;

    const reasonBadge = document.createElement('span');
    let sourceClass = 'is-popular';
    if (item.source === 'ml') {
        const tierSuffix = item.matchTier ? ` is-ml-${item.matchTier}` : '';
        sourceClass = `is-ml${tierSuffix}`;
    } else if (item.source === 'tmdb') {
        sourceClass = 'is-tmdb';
    } else if (item.source === 'community') {
        sourceClass = 'is-community';
    }
    reasonBadge.className = `rec-reason-badge ${sourceClass}${hasHoverScore ? ' has-hover-score' : ''}`;
    reasonBadge.title = item.reason || 'Recommended';

    if (hasHoverScore) {
        const defaultText = document.createElement('span');
        defaultText.className = 'rec-badge-default';
        defaultText.textContent = item.reason || 'Recommended';

        const hoverText = document.createElement('span');
        hoverText.className = 'rec-badge-hover';
        hoverText.textContent = `~${Number(item.predictedRating).toFixed(1)}/10`;

        reasonBadge.append(defaultText, hoverText);
    } else {
        reasonBadge.textContent = item.reason || 'Recommended';
    }

    const overlay = document.createElement('div');
    overlay.className = 'movie-overlay';

    const overlayTop = document.createElement('div');
    overlayTop.className = 'overlay-top';

    const votesEl = document.createElement('span');
    votesEl.className = 'movie-votes';
    if (item.voteCount !== null && item.voteCount !== undefined) {
        votesEl.textContent = `${Number(item.voteCount).toLocaleString()} votes`;
    } else {
        votesEl.textContent = item.category || (isSeries ? 'Series' : 'Movie');
    }

    const ratingEl = document.createElement('span');
    ratingEl.className = 'movie-rating';
    if (item.voteAverage !== null && item.voteAverage !== undefined) {
        ratingEl.textContent = `${Number(item.voteAverage).toFixed(1)}/10`;
    } else {
        ratingEl.textContent = 'N/A';
    }

    overlayTop.append(votesEl, ratingEl);

    const overlayBottom = document.createElement('div');
    overlayBottom.className = 'overlay-bottom';

    const h3 = document.createElement('h3');
    h3.textContent = title;

    const yearEl = document.createElement('span');
    yearEl.className = 'movie-year';
    yearEl.textContent = year;

    overlayBottom.append(h3, yearEl);

    if (item.source === 'tmdb' && item.reason) {
        const overlayReason = document.createElement('span');
        overlayReason.className = 'rec-overlay-reason';
        overlayReason.textContent = item.reason;
        overlayBottom.appendChild(overlayReason);
    }
    overlay.append(overlayTop, overlayBottom);
    card.append(img, reasonBadge, overlay);

    return card;
}

async function loadRecommendations(isAppend = false, forceRefresh = false) {
    const grid = document.getElementById('recommendationsGrid');
    const modeBadge = document.getElementById('recModeBadge');
    const hintText = document.getElementById('recHintText');
    const refreshBtn = document.getElementById('refreshRecsBtn');
    const loadMoreBtn = document.getElementById('recsLoadMoreBtn');
    if (!grid) return;

    if (!getCurrentUser()) return;

    if (isAppend) {
        recsPage++;
        if (loadMoreBtn) loadMoreBtn.disabled = true;
    } else {
        recsPage = 1;
        setGridStatus(grid, 'Loading recommendations...');
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    }

    if (refreshBtn) refreshBtn.disabled = true;

    const params = new URLSearchParams({
        page: String(recsPage),
        pageSize: '10'
    });
    if (forceRefresh) {
        params.append('refresh', 'true');
    }

    try {
        const response = await authFetch(`${RECOMMENDATIONS_API_URL}?${params.toString()}`);
        if (!response.ok) {
            throw new Error('API error');
        }

        const data = await response.json();
        const items = Array.isArray(data.items) ? data.items : [];

        if (!isAppend) {
            if (modeBadge) {
                modeBadge.textContent = data.modeLabel || 'Recommended';
                modeBadge.className = `rec-mode-badge mode-${data.mode || 'cold-start'}`;
                modeBadge.classList.remove('is-hidden');
            }

            if (hintText) {
                if (data.hint) {
                    hintText.textContent = data.hint;
                    hintText.classList.remove('is-hidden');
                } else {
                    hintText.classList.add('is-hidden');
                }
            }
        }

        if (!isAppend && items.length === 0) {
            setGridStatus(grid, 'Rate a few movies or series in your ranking to see personalized picks.');
            if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
            return;
        }

        const cards = items.map(createRecommendationCard);
        if (isAppend) {
            grid.append(...cards);
        } else {
            grid.replaceChildren(...cards);
        }

        if (loadMoreBtn) {
            loadMoreBtn.classList.toggle('is-hidden', !data.hasMore);
        }
        lastRecsLoadedAt = Date.now();
    } catch {
        if (!isAppend) {
            setGridStatus(grid, 'Unable to load recommendations right now.');
        }
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    } finally {
        if (refreshBtn) refreshBtn.disabled = false;
        if (loadMoreBtn) loadMoreBtn.disabled = false;
    }
}

function switchFilter(filterType) {
    currentHomeFilter = filterType;
    homePage = 1;

    const buttons = document.querySelectorAll('.filter-buttons .filter-btn');
    for (const btn of buttons) {
        btn.classList.toggle('active', btn.dataset.filter === filterType);
    }
    loadHomeMovies(filterType, false);
}

async function loadHomeMovies(filterType, isAppend = false) {
    filterType = filterType || currentHomeFilter;
    const grid = document.getElementById('moviesGrid');
    const loadMoreBtn = document.getElementById('homeLoadMoreBtn');
    if (!grid) return;

    if (isAppend) {
        homePage++;
    } else {
        homePage = 1;
        setGridStatus(grid, 'Loading movies...');
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    }

    const params = new URLSearchParams();
    params.append('page', homePage);

    if (filterType === 'today') {
        params.append('sortBy', 'popularity.desc');
    } else if (filterType === 'year') {
        params.append('sortBy', 'vote_count.desc');
        params.append('year', new Date().getFullYear());
    } else {
        params.append('sortBy', 'vote_count.desc');
    }

    if (homeAbortController) {
        homeAbortController.abort();
    }
    homeAbortController = new AbortController();

    try {
        const response = await fetch(`${MOVIES_API_URL}?${params.toString()}`, {
            signal: homeAbortController.signal
        });
        if (!response.ok) {
            throw new Error('API error');
        }
        const data = await response.json();
        const movies = Array.isArray(data) ? data : (data.results || []);
        const totalPages = Array.isArray(data) ? (movies.length === 20 ? homePage + 1 : homePage) : (data.totalPages || 1);

        const cardElements = movies.map((m) => createMediaCard(m, 'movie'));

        if (isAppend) {
            grid.append(...cardElements);
        } else {
            grid.replaceChildren(...cardElements);
        }

        if (loadMoreBtn) {
            loadMoreBtn.classList.toggle('is-hidden', homePage >= totalPages);
        }
    } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (!isAppend) {
            setGridStatus(grid, 'Unable to load movies right now. Please try again in a moment.');
        }
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    }
}

function initHomePage() {
    const filterButtons = document.querySelectorAll('.filter-buttons .filter-btn');
    for (const btn of filterButtons) {
        btn.addEventListener('click', () => {
            if (btn.dataset.filter) {
                switchFilter(btn.dataset.filter);
            }
        });
    }

    const loadMoreBtn = document.getElementById('homeLoadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => loadHomeMovies(currentHomeFilter, true));
    }

    const refreshRecsBtn = document.getElementById('refreshRecsBtn');
    if (refreshRecsBtn) {
        refreshRecsBtn.addEventListener('click', () => loadRecommendations(false, true));
    }

    const recsLoadMoreBtn = document.getElementById('recsLoadMoreBtn');
    if (recsLoadMoreBtn) {
        recsLoadMoreBtn.addEventListener('click', () => loadRecommendations(true, false));
    }

    const heroBanner = document.getElementById('homeHeroBanner');
    const homeNextBannerBtn = document.getElementById('homeNextBannerBtn');
    if (heroBanner) {
        startBannerRotation(heroBanner, {
            intervalMs: 60000,
            nextButton: homeNextBannerBtn
        });
    }

    loadRecommendations(false, false);
    loadHomeMovies('today', false);

    window.addEventListener('pageshow', (event) => {
        if (event.persisted || hasPendingRankingUpdate()) {
            loadRecommendations(false, false);
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && hasPendingRankingUpdate()) {
            loadRecommendations(false, false);
        }
    });

    window.addEventListener('storage', (event) => {
        if (event.key === RANKING_UPDATED_KEY && !document.hidden) {
            loadRecommendations(false, false);
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHomePage, { once: true });
} else {
    initHomePage();
}
