const MOVIES_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.movies) || 'http://localhost:5131/api/movies';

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

function setGridStatus(grid, text) {
    grid.replaceChildren();
    const p = document.createElement('p');
    p.className = 'grid-status-message';
    p.textContent = text;
    grid.appendChild(p);
}

function createHomeMovieCard(m) {
    const posterPath = m.poster_path || m.posterPath;
    const releaseDate = m.release_date || m.releaseDate;
    const voteAvg = m.vote_average !== undefined ? m.vote_average : m.voteAverage;
    const voteCnt = m.vote_count !== undefined ? m.vote_count : m.voteCount;

    const year = releaseDate ? releaseDate.split('-')[0] : 'N/A';
    const rating = voteAvg !== undefined && voteAvg !== null ? Number(voteAvg).toFixed(1) : 'N/A';
    const votes = voteCnt !== undefined && voteCnt !== null ? Number(voteCnt).toLocaleString() : '0';
    const posterSrc = posterPath 
        ? 'https://image.tmdb.org/t/p/w500' + posterPath 
        : 'https://placehold.co/500x750/2D3354/D8E3ED?text=' + encodeURIComponent(m.title || 'Movie');

    const template = document.getElementById('movieCardTemplate');
    if (template) {
        const card = template.content.firstElementChild.cloneNode(true);
        card.href = `movie-details.html?id=${m.id}`;
        card.dataset.id = m.id;

        const img = card.querySelector('img');
        if (img) {
            img.src = posterSrc;
            img.alt = m.title || 'Movie';
        }

        const votesEl = card.querySelector('.movie-votes');
        if (votesEl) votesEl.textContent = `${votes} votes`;

        const ratingEl = card.querySelector('.movie-rating');
        if (ratingEl) ratingEl.textContent = `${rating}/10`;

        const titleEl = card.querySelector('.overlay-bottom h3');
        if (titleEl) titleEl.textContent = m.title || '';

        const yearEl = card.querySelector('.movie-year');
        if (yearEl) yearEl.textContent = year;

        return card;
    }

    const card = document.createElement('a');
    card.href = `movie-details.html?id=${m.id}`;
    card.className = 'movie-card';
    card.dataset.id = m.id;

    const img = document.createElement('img');
    img.src = posterSrc;
    img.alt = m.title || '';

    const overlay = document.createElement('div');
    overlay.className = 'movie-overlay';

    const overlayTop = document.createElement('div');
    overlayTop.className = 'overlay-top';
    const votesSpan = document.createElement('span');
    votesSpan.className = 'movie-votes';
    votesSpan.textContent = `${votes} votes`;
    const ratingSpan = document.createElement('span');
    ratingSpan.className = 'movie-rating';
    ratingSpan.textContent = `${rating}/10`;
    overlayTop.append(votesSpan, ratingSpan);

    const overlayBottom = document.createElement('div');
    overlayBottom.className = 'overlay-bottom';
    const titleH3 = document.createElement('h3');
    titleH3.textContent = m.title || '';
    const yearSpan = document.createElement('span');
    yearSpan.className = 'movie-year';
    yearSpan.textContent = year;
    overlayBottom.append(titleH3, yearSpan);

    overlay.append(overlayTop, overlayBottom);
    card.append(img, overlay);

    return card;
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

        const cardElements = movies.map(createHomeMovieCard);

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

document.addEventListener('DOMContentLoaded', () => {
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
});
