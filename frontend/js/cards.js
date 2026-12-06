export function setGridStatus(container, text) {
    container.replaceChildren();
    const p = document.createElement('p');
    p.className = 'grid-status-message';
    p.textContent = text;
    container.appendChild(p);
}

export function formatRuntime(minutes) {
    if (!minutes) return 'N/A';
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) return `${mins}m`;
    return `${hrs}h ${mins}m`;
}

export function createMediaCard(item, mediaType = 'movie') {
    const isSeries = mediaType === 'series';
    const title = isSeries ? (item.name || item.title || 'Series') : (item.title || 'Movie');
    const dateValue = isSeries
        ? (item.first_air_date || item.firstAirDate || item.release_date || item.releaseDate)
        : (item.release_date || item.releaseDate);
    const posterPath = item.poster_path || item.posterPath;
    const voteAvg = item.vote_average !== undefined ? item.vote_average : item.voteAverage;
    const voteCnt = item.vote_count !== undefined ? item.vote_count : item.voteCount;

    const year = dateValue ? dateValue.split('-')[0] : 'N/A';
    const rating = voteAvg !== undefined && voteAvg !== null ? Number(voteAvg).toFixed(1) : 'N/A';
    const votes = voteCnt !== undefined && voteCnt !== null ? Number(voteCnt).toLocaleString() : '0';
    const posterSrc = posterPath
        ? `https://image.tmdb.org/t/p/w500${posterPath}`
        : `https://placehold.co/500x750/2D3354/D8E3ED?text=${encodeURIComponent(title)}`;

    const template = document.getElementById('movieCardTemplate');
    const card = template.content.firstElementChild.cloneNode(true);
    card.href = `${isSeries ? 'series-details.html' : 'movie-details.html'}?id=${item.id}`;
    card.dataset.id = item.id;

    const img = card.querySelector('img');
    if (img) {
        img.src = posterSrc;
        img.alt = title;
    }

    const votesEl = card.querySelector('.movie-votes');
    if (votesEl) votesEl.textContent = `${votes} votes`;

    const ratingEl = card.querySelector('.movie-rating');
    if (ratingEl) ratingEl.textContent = `${rating}/10`;

    const titleEl = card.querySelector('.overlay-bottom h3');
    if (titleEl) titleEl.textContent = title;

    const yearEl = card.querySelector('.movie-year');
    if (yearEl) yearEl.textContent = year;

    return card;
}

export function createCastCard(actor) {
    const template = document.getElementById('castCardTemplate');
    const photoPath = actor.profile_path || actor.profilePath;
    const actorName = actor.name || 'Unknown';
    const characterName = actor.character || 'Actor';

    const card = template.content.firstElementChild.cloneNode(true);
    const img = card.querySelector('.cast-avatar');
    const placeholder = card.querySelector('.cast-avatar-placeholder');
    const nameEl = card.querySelector('.cast-name');
    const charEl = card.querySelector('.cast-character');

    if (photoPath && img) {
        img.src = `https://image.tmdb.org/t/p/w185${photoPath}`;
        img.alt = actorName;
    } else if (img && placeholder) {
        img.classList.add('is-hidden');
        placeholder.textContent = actorName.charAt(0);
        placeholder.classList.remove('is-hidden');
    }

    if (nameEl) nameEl.textContent = actorName;
    if (charEl) charEl.textContent = characterName;

    return card;
}

export function initBrowsePage(config) {
    const {
        apiUrl,
        mediaType,
        genreSelectId,
        sortSelectId,
        yearFromId,
        yearToId,
        minVotesForTopRated,
        loadingText,
        emptyText,
        errorText
    } = config;

    let currentPage = 1;
    let abortController = null;

    function renderItems(items, isAppend) {
        const container = document.querySelector('.movies-results-grid');
        if (!container) return;

        if (!isAppend && items.length === 0) {
            setGridStatus(container, emptyText);
            return;
        }

        const cards = items.map((item) => createMediaCard(item, mediaType));
        if (isAppend) {
            container.append(...cards);
        } else {
            container.replaceChildren(...cards);
        }
    }

    async function fetchItems(isAppend = false) {
        const container = document.querySelector('.movies-results-grid');
        const loadMoreBtn = document.getElementById('loadMoreBtn');
        if (!container) return;

        if (isAppend) {
            currentPage++;
        } else {
            currentPage = 1;
            setGridStatus(container, loadingText);
            if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
        }

        const searchInput = document.querySelector('.search-box-large input');
        const genreSelect = document.getElementById(genreSelectId);
        const sortSelect = document.getElementById(sortSelectId);
        const yearFromInput = document.getElementById(yearFromId);
        const yearToInput = document.getElementById(yearToId);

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
            params.append('minVotes', minVotesForTopRated);
        }

        if (abortController) {
            abortController.abort();
        }
        abortController = new AbortController();

        try {
            const response = await fetch(`${apiUrl}?${params.toString()}`, {
                signal: abortController.signal
            });
            if (!response.ok) {
                throw new Error('API error');
            }
            const data = await response.json();
            const items = Array.isArray(data) ? data : (data.results || []);
            const totalPages = Array.isArray(data)
                ? (items.length === 20 ? currentPage + 1 : currentPage)
                : (data.totalPages || 1);

            renderItems(items, isAppend);
            if (loadMoreBtn) {
                loadMoreBtn.classList.toggle('is-hidden', currentPage >= totalPages);
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            if (!isAppend) {
                setGridStatus(container, errorText);
            }
            if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
        }
    }

    async function loadGenres() {
        const genreSelect = document.getElementById(genreSelectId);
        if (!genreSelect) return;

        try {
            const response = await fetch(`${apiUrl}/genres`);
            if (!response.ok) return;
            const genres = await response.json();
            for (const g of genres) {
                const opt = document.createElement('option');
                opt.value = g.id;
                opt.textContent = g.name;
                genreSelect.appendChild(opt);
            }
        } catch {
            // Genre dropdown still works with default "All genres" option.
        }
    }

    function init() {
        const searchInput = document.querySelector('.search-box-large input');
        const genreSelect = document.getElementById(genreSelectId);
        const sortSelect = document.getElementById(sortSelectId);
        const yearFromInput = document.getElementById(yearFromId);
        const yearToInput = document.getElementById(yearToId);
        const loadMoreBtn = document.getElementById('loadMoreBtn');

        let debounceTimer;
        function debouncedFetch() {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => fetchItems(false), 350);
        }

        if (searchInput) searchInput.addEventListener('input', debouncedFetch);
        if (genreSelect) genreSelect.addEventListener('change', () => fetchItems(false));
        if (sortSelect) sortSelect.addEventListener('change', () => fetchItems(false));
        if (yearFromInput) yearFromInput.addEventListener('input', debouncedFetch);
        if (yearToInput) yearToInput.addEventListener('input', debouncedFetch);
        if (loadMoreBtn) loadMoreBtn.addEventListener('click', () => fetchItems(true));

        loadGenres();
        fetchItems(false);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
}
