const API_BASE_URL = 'http://localhost:5131/api/series';

let currentPage = 1;

function createSeriesCard(s) {
    const title = s.name || s.title || 'Series';
    const firstAirDate = s.first_air_date || s.firstAirDate || s.release_date || s.releaseDate;
    const posterPath = s.poster_path || s.posterPath;
    const voteAvg = s.vote_average !== undefined ? s.vote_average : s.voteAverage;
    const voteCnt = s.vote_count !== undefined ? s.vote_count : s.voteCount;

    const year = firstAirDate ? firstAirDate.split('-')[0] : 'N/A';
    const rating = voteAvg !== undefined && voteAvg !== null ? Number(voteAvg).toFixed(1) : 'N/A';
    const votes = voteCnt !== undefined && voteCnt !== null ? Number(voteCnt).toLocaleString() : '0';
    const posterSrc = posterPath 
        ? 'https://image.tmdb.org/t/p/w500' + posterPath 
        : 'https://placehold.co/500x750/2D3354/D8E3ED?text=' + encodeURIComponent(title);

    return '<a href="series-details.html?id=' + s.id + '" class="movie-card" data-id="' + s.id + '">' +
        '<img src="' + posterSrc + '" alt="' + title + '">' +
        '<div class="movie-overlay">' +
            '<div class="overlay-top">' +
                '<span class="movie-votes">' + votes + ' votes</span>' +
                '<span class="movie-rating">' + rating + '/10</span>' +
            '</div>' +
            '<div class="overlay-bottom">' +
                '<h3>' + title + '</h3>' +
                '<span class="movie-year">' + year + '</span>' +
            '</div>' +
        '</div>' +
    '</a>';
}

function renderBrowseSeries(seriesList, isAppend) {
    const container = document.querySelector('.movies-results-grid');
    if (!container) return;

    if (!isAppend && (!seriesList || seriesList.length === 0)) {
        container.innerHTML = '<p>No series match the criteria...</p>';
        return;
    }

    let html = '';
    for (const s of seriesList) {
        html += createSeriesCard(s);
    }

    if (isAppend) {
        container.insertAdjacentHTML('beforeend', html);
    } else {
        container.innerHTML = html;
    }
}

async function fetchSeries(isAppend = false) {
    const container = document.querySelector('.movies-results-grid');
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (!container) return;

    if (isAppend) {
        currentPage++;
    } else {
        currentPage = 1;
        container.innerHTML = '<p>Loading series...</p>';
        if (loadMoreBtn) loadMoreBtn.style.display = 'none';
    }

    const searchInput = document.querySelector('.search-box-large input');
    const genreSelect = document.getElementById('seriesGenreSelect');
    const sortSelect = document.getElementById('seriesSortSelect');
    const yearFromInput = document.getElementById('seriesYearFrom');
    const yearToInput = document.getElementById('seriesYearTo');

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
        params.append('minVotes', 500);
    }

    try {
        const response = await fetch(`${API_BASE_URL}?${params.toString()}`);
        if (!response.ok) {
            throw new Error('API error');
        }
        const seriesList = await response.json();
        renderBrowseSeries(seriesList, isAppend);

        if (loadMoreBtn) {
            loadMoreBtn.style.display = (seriesList && seriesList.length === 20) ? 'inline-block' : 'none';
        }
    } catch (err) {
        if (!isAppend) {
            container.innerHTML = '<p>Error loading series. Make sure backend is running on http://localhost:5131.</p>';
        }
        if (loadMoreBtn) loadMoreBtn.style.display = 'none';
    }
}

function initSeriesPage() {
    const searchInput = document.querySelector('.search-box-large input');
    const genreSelect = document.getElementById('seriesGenreSelect');
    const sortSelect = document.getElementById('seriesSortSelect');
    const yearFromInput = document.getElementById('seriesYearFrom');
    const yearToInput = document.getElementById('seriesYearTo');
    const loadMoreBtn = document.getElementById('loadMoreBtn');

    let debounceTimer;
    function debouncedFetch() {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchSeries(false), 350);
    }

    if (searchInput) {
        searchInput.addEventListener('input', debouncedFetch);
    }

    if (genreSelect) {
        genreSelect.addEventListener('change', () => fetchSeries(false));
    }

    if (sortSelect) {
        sortSelect.addEventListener('change', () => fetchSeries(false));
    }

    if (yearFromInput) {
        yearFromInput.addEventListener('input', debouncedFetch);
    }

    if (yearToInput) {
        yearToInput.addEventListener('input', debouncedFetch);
    }

    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => fetchSeries(true));
    }

    loadSeriesGenres();
    fetchSeries(false);
}

async function loadSeriesGenres() {
    const genreSelect = document.getElementById('seriesGenreSelect');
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
    initSeriesPage();
});
