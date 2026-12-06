const MOVIES_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.movies) || 'http://localhost:5131/api/movies';

let currentPage = 1;
let moviesAbortController = null;

function setGridStatus(container, text) {
    container.replaceChildren();
    const p = document.createElement('p');
    p.className = 'grid-status-message';
    p.textContent = text;
    container.appendChild(p);
}

function createMovieCard(m) {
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

function renderBrowseMovies(moviesList, isAppend) {
    const container = document.querySelector('.movies-results-grid');
    if (!container) return;

    if (!isAppend && (!moviesList || moviesList.length === 0)) {
        setGridStatus(container, 'No movies match the criteria...');
        return;
    }

    const cards = (moviesList || []).map(createMovieCard);

    if (isAppend) {
        container.append(...cards);
    } else {
        container.replaceChildren(...cards);
    }
}

async function fetchMovies(isAppend = false) {
    const container = document.querySelector('.movies-results-grid');
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (!container) return;

    if (isAppend) {
        currentPage++;
    } else {
        currentPage = 1;
        setGridStatus(container, 'Loading movies...');
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    }

    const searchInput = document.querySelector('.search-box-large input');
    const genreSelect = document.getElementById('movieGenreSelect');
    const sortSelect = document.getElementById('movieSortSelect');
    const yearFromInput = document.getElementById('yearFrom');
    const yearToInput = document.getElementById('yearTo');

    const query = searchInput ? searchInput.value.trim() : '';
    const selectedGenre = genreSelect ? genreSelect.value : '';
    const sortBy = sortSelect ? sortSelect.value : 'vote_count.desc';
    const yearFrom = yearFromInput ? yearFromInput.value.trim() : '';
    const yearTo = yearToInput ? yearToInput.value.trim() : '';

    const params = new URLSearchParams();
    params.append('page', currentPage);
    if (query) params.append('query', query);

    if (selectedGenre === 'anime') {
        params.append('genreId', '16');
        params.append('originalLanguage', 'ja');
    } else if (selectedGenre) {
        params.append('genreId', selectedGenre);
    }

    if (yearFrom) params.append('yearFrom', yearFrom);
    if (yearTo) params.append('yearTo', yearTo);

    params.append('sortBy', sortBy);
    if (sortBy === 'vote_average.desc') {
        params.append('minVotes', 1000);
    }

    if (moviesAbortController) {
        moviesAbortController.abort();
    }
    moviesAbortController = new AbortController();

    try {
        const response = await fetch(`${MOVIES_API_URL}?${params.toString()}`, {
            signal: moviesAbortController.signal
        });
        if (!response.ok) {
            throw new Error('API error');
        }
        const data = await response.json();
        const movies = Array.isArray(data) ? data : (data.results || []);
        const totalPages = Array.isArray(data) ? (movies.length === 20 ? currentPage + 1 : currentPage) : (data.totalPages || 1);
        renderBrowseMovies(movies, isAppend);

        if (loadMoreBtn) {
            loadMoreBtn.classList.toggle('is-hidden', currentPage >= totalPages);
        }
    } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (!isAppend) {
            setGridStatus(container, 'Unable to load movies right now. Please try again in a moment.');
        }
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    }
}

function initMoviesPage() {
    const searchInput = document.querySelector('.search-box-large input');
    const genreSelect = document.getElementById('movieGenreSelect');
    const sortSelect = document.getElementById('movieSortSelect');
    const yearFromInput = document.getElementById('yearFrom');
    const yearToInput = document.getElementById('yearTo');
    const loadMoreBtn = document.getElementById('loadMoreBtn');

    let debounceTimer;
    function debouncedFetch() {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchMovies(false), 350);
    }

    if (searchInput) {
        searchInput.addEventListener('input', debouncedFetch);
    }

    if (genreSelect) {
        genreSelect.addEventListener('change', () => fetchMovies(false));
    }

    if (sortSelect) {
        sortSelect.addEventListener('change', () => fetchMovies(false));
    }

    if (yearFromInput) {
        yearFromInput.addEventListener('input', debouncedFetch);
    }

    if (yearToInput) {
        yearToInput.addEventListener('input', debouncedFetch);
    }

    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => fetchMovies(true));
    }

    loadMovieGenres();
    fetchMovies(false);
}

async function loadMovieGenres() {
    const genreSelect = document.getElementById('movieGenreSelect');
    if (!genreSelect) return;

    try {
        const response = await fetch(`${MOVIES_API_URL}/genres`);
        if (!response.ok) return;
        const genres = await response.json();
        for (const g of genres) {
            const opt = document.createElement('option');
            opt.value = g.id;
            opt.textContent = g.name;
            genreSelect.appendChild(opt);
        }
    } catch {
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initMoviesPage();
});
