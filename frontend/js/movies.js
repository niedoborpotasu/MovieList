const API_BASE_URL = 'http://localhost:5131/api/movies';

let currentPage = 1;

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

    return '<a href="movie-details.html?id=' + m.id + '" class="movie-card" data-id="' + m.id + '">' +
        '<img src="' + posterSrc + '" alt="' + (m.title || '') + '">' +
        '<div class="movie-overlay">' +
            '<div class="overlay-top">' +
                '<span class="movie-votes">' + votes + ' votes</span>' +
                '<span class="movie-rating">' + rating + '/10</span>' +
            '</div>' +
            '<div class="overlay-bottom">' +
                '<h3>' + (m.title || '') + '</h3>' +
                '<span class="movie-year">' + year + '</span>' +
            '</div>' +
        '</div>' +
    '</a>';
}

function renderBrowseMovies(moviesList, isAppend) {
    const container = document.querySelector('.movies-results-grid');
    if (!container) return;

    if (!isAppend && (!moviesList || moviesList.length === 0)) {
        container.innerHTML = '<p>No movies match the criteria...</p>';
        return;
    }

    let html = '';
    for (const m of moviesList) {
        html += createMovieCard(m);
    }

    if (isAppend) {
        container.insertAdjacentHTML('beforeend', html);
    } else {
        container.innerHTML = html;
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
        container.innerHTML = '<p>Loading movies...</p>';
        if (loadMoreBtn) loadMoreBtn.style.display = 'none';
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

    try {
        const response = await fetch(`${API_BASE_URL}?${params.toString()}`);
        if (!response.ok) {
            throw new Error('API error');
        }
        const movies = await response.json();
        renderBrowseMovies(movies, isAppend);

        if (loadMoreBtn) {
            loadMoreBtn.style.display = (movies && movies.length === 20) ? 'inline-block' : 'none';
        }
    } catch (err) {
        if (!isAppend) {
            container.innerHTML = '<p>Error loading movies. Make sure backend is running on http://localhost:5131.</p>';
        }
        if (loadMoreBtn) loadMoreBtn.style.display = 'none';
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
        const response = await fetch(`${API_BASE_URL}/genres`);
        if (!response.ok) return;
        const genres = await response.json();
        for (const g of genres) {
            const opt = document.createElement('option');
            opt.value = g.id;
            opt.textContent = g.name;
            genreSelect.appendChild(opt);
        }
    } catch (e) {
    }
}

document.addEventListener('DOMContentLoaded', function() {
    initMoviesPage();
});
