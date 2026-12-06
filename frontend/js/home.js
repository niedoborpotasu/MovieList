import { API_ENDPOINTS } from './config.js';
import './auth.js';
import './header.js';
import { setGridStatus, createMediaCard } from './cards.js';

const MOVIES_API_URL = API_ENDPOINTS.movies;

let homePage = 1;
let currentHomeFilter = 'today';
let homeAbortController = null;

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
    loadHomeMovies('today', false);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHomePage, { once: true });
} else {
    initHomePage();
}
