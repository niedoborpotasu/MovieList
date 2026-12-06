const MOVIES_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.movies) || 'http://localhost:5131/api/movies';
const RANKING_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.ranking) || 'http://localhost:5131/api/ranking';

let currentMovie = null;
let currentPosterSrc = '';
let statusMsgTimeout = null;

function formatRuntime(minutes) {
    if (!minutes) return 'N/A';
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) return `${mins}m`;
    return `${hrs}h ${mins}m`;
}

function showRankingStatus(text, isError) {
    const msg = document.getElementById('rankingStatusMsg');
    if (!msg) return;

    clearTimeout(statusMsgTimeout);
    msg.textContent = text;
    msg.className = `ranking-status-msg is-visible ${isError ? 'error' : 'success'}`;

    statusMsgTimeout = setTimeout(() => {
        msg.classList.remove('is-visible');
    }, 2500);
}

function createCastCard(actor) {
    const template = document.getElementById('castCardTemplate');
    const photoPath = actor.profile_path || actor.profilePath;
    const actorName = actor.name || 'Unknown';
    const characterName = actor.character || 'Actor';

    if (template) {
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

    const card = document.createElement('div');
    card.className = 'cast-card';

    if (photoPath) {
        const img = document.createElement('img');
        img.src = `https://image.tmdb.org/t/p/w185${photoPath}`;
        img.alt = actorName;
        img.className = 'cast-avatar';
        card.appendChild(img);
    } else {
        const placeholder = document.createElement('div');
        placeholder.className = 'cast-avatar-placeholder';
        placeholder.textContent = actorName.charAt(0);
        card.appendChild(placeholder);
    }

    const nameDiv = document.createElement('div');
    nameDiv.className = 'cast-name';
    nameDiv.textContent = actorName;

    const charDiv = document.createElement('div');
    charDiv.className = 'cast-character';
    charDiv.textContent = characterName;

    card.append(nameDiv, charDiv);
    return card;
}

function renderMovieDetails(movie) {
    currentMovie = movie;

    const loadingEl = document.getElementById('movieLoading');
    const errorEl = document.getElementById('movieError');
    const heroEl = document.getElementById('movieHero');
    const castSection = document.getElementById('movieCastSection');
    const castGrid = document.getElementById('movieCastGrid');

    if (!heroEl) return;

    document.title = `${movie.title || 'Movie'} - MovieList`;

    const posterPath = movie.poster_path || movie.posterPath;
    const releaseDate = movie.release_date || movie.releaseDate;
    const voteAvg = movie.vote_average !== undefined ? movie.vote_average : movie.voteAverage;
    const voteCnt = movie.vote_count !== undefined ? movie.vote_count : movie.voteCount;
    const runtime = movie.runtime;
    const overview = movie.overview || 'No description available for this title.';

    const year = releaseDate ? releaseDate.split('-')[0] : 'N/A';
    const rating = voteAvg !== undefined && voteAvg !== null ? Number(voteAvg).toFixed(1) : 'N/A';
    const votes = voteCnt !== undefined && voteCnt !== null ? Number(voteCnt).toLocaleString() : '0';
    const runtimeFormatted = formatRuntime(runtime);

    currentPosterSrc = posterPath 
        ? 'https://image.tmdb.org/t/p/w500' + posterPath 
        : 'https://placehold.co/500x750/2D3354/D8E3ED?text=' + encodeURIComponent(movie.title || 'Movie');

    const posterImg = document.getElementById('moviePoster');
    if (posterImg) {
        posterImg.src = currentPosterSrc;
        posterImg.alt = movie.title || 'Movie Poster';
    }

    const titleEl = document.getElementById('movieTitle');
    if (titleEl) titleEl.textContent = movie.title || 'Movie Details';

    const yearEl = document.getElementById('movieYear');
    if (yearEl) yearEl.textContent = year;

    const runtimeEl = document.getElementById('movieRuntime');
    if (runtimeEl) runtimeEl.textContent = runtimeFormatted;

    const ratingEl = document.getElementById('movieRating');
    if (ratingEl) ratingEl.textContent = `${rating} / 10 (${votes} votes)`;

    const genresRow = document.getElementById('movieGenres');
    if (genresRow) {
        genresRow.replaceChildren();
        if (movie.genres && movie.genres.length > 0) {
            for (const g of movie.genres) {
                const tag = document.createElement('span');
                tag.className = 'genre-tag';
                tag.textContent = g.name;
                genresRow.appendChild(tag);
            }
        }
    }

    let directorName = 'Not specified';
    if (movie.credits && movie.credits.crew) {
        const director = movie.credits.crew.find(c => c.job && c.job.toLowerCase() === 'director');
        if (director) {
            directorName = director.name;
        }
    }
    const directorEl = document.getElementById('movieDirector');
    if (directorEl) directorEl.textContent = directorName;

    const overviewEl = document.getElementById('movieOverview');
    if (overviewEl) overviewEl.textContent = overview;

    if (castSection && castGrid) {
        castGrid.replaceChildren();
        if (movie.credits && movie.credits.cast && movie.credits.cast.length > 0) {
            const topCast = movie.credits.cast.slice(0, 8);
            for (const actor of topCast) {
                castGrid.appendChild(createCastCard(actor));
            }
            castSection.classList.remove('is-hidden');
        } else {
            castSection.classList.add('is-hidden');
        }
    }

    if (loadingEl) loadingEl.classList.add('is-hidden');
    if (errorEl) errorEl.classList.add('is-hidden');
    heroEl.classList.remove('is-hidden');
}

function showDetailsError(message, buttonText = 'Back to movies', buttonHref = 'movies.html') {
    const loadingEl = document.getElementById('movieLoading');
    const errorEl = document.getElementById('movieError');
    const errorText = document.getElementById('movieErrorText');
    const heroEl = document.getElementById('movieHero');
    const castSection = document.getElementById('movieCastSection');

    if (loadingEl) loadingEl.classList.add('is-hidden');
    if (heroEl) heroEl.classList.add('is-hidden');
    if (castSection) castSection.classList.add('is-hidden');

    if (errorEl) {
        if (errorText) errorText.textContent = message;
        const btn = errorEl.querySelector('.movie-error-btn');
        if (btn) {
            btn.textContent = buttonText;
            btn.href = buttonHref;
        }
        errorEl.classList.remove('is-hidden');
    }
}

async function fetchMovieDetails() {
    const params = new URLSearchParams(window.location.search);
    const movieId = params.get('id');

    if (!movieId) {
        showDetailsError('No movie specified.', 'Browse movies', 'movies.html');
        return;
    }

    try {
        const response = await fetch(`${MOVIES_API_URL}/${movieId}`);
        if (!response.ok) {
            throw new Error('Movie not found');
        }
        const movie = await response.json();
        renderMovieDetails(movie);
    } catch {
        showDetailsError('Unable to load movie details. Please ensure the backend is running on http://localhost:5131.', 'Back to movies', 'movies.html');
    }
}

function initAddToRanking() {
    const addBtn = document.getElementById('addToRankingBtn');
    const statusSelect = document.getElementById('rankingStatusSelect');
    const ratingInput = document.getElementById('rankingRatingInput');

    if (!addBtn) return;

    addBtn.addEventListener('click', async () => {
        if (!currentMovie) return;

        const currentUser = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        if (!currentUser) {
            showRankingStatus('Please sign in to add to ranking.', true);
            setTimeout(() => {
                window.location.href = 'login.html';
            }, 1500);
            return;
        }

        const selectedStatus = statusSelect ? statusSelect.value : 'To Watch';
        let parsedRating = null;

        if (ratingInput && ratingInput.value.trim() !== '') {
            const val = parseFloat(ratingInput.value.trim());
            if (isNaN(val) || val < 1 || val > 10) {
                showRankingStatus('Rating must be between 1 and 10.', true);
                return;
            }
            parsedRating = Math.round(val * 10) / 10;
        }

        const releaseDate = currentMovie.release_date || currentMovie.releaseDate;
        const yearVal = releaseDate ? parseInt(releaseDate.split('-')[0], 10) : null;

        try {
            const res = await authFetch(RANKING_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tmdbId: currentMovie.id,
                    title: currentMovie.title,
                    poster: currentPosterSrc,
                    year: yearVal,
                    watchStatus: selectedStatus,
                    rating: parsedRating,
                    mediaType: 'Movie'
                })
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(errText || 'Failed to add to ranking');
            }

            showRankingStatus('Added to ranking!', false);
        } catch (err) {
            showRankingStatus(err.message || 'Failed to add to ranking.', true);
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initAddToRanking();
    fetchMovieDetails();
});
