import { API_ENDPOINTS } from './config.js';
import { getCurrentUser, authFetch } from './auth.js';
import './header.js';
import { createCastCard, formatRuntime } from './cards.js';

const MOVIES_API_URL = API_ENDPOINTS.movies;
const RANKING_API_URL = API_ENDPOINTS.ranking;

let currentMovie = null;
let currentPosterSrc = '';
let statusMsgTimeout = null;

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
        ? `https://image.tmdb.org/t/p/w500${posterPath}`
        : `https://placehold.co/500x750/2D3354/D8E3ED?text=${encodeURIComponent(movie.title || 'Movie')}`;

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
        const director = movie.credits.crew.find((c) => c.job && c.job.toLowerCase() === 'director');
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

function syncRatingInputWithStatus() {
    const statusSelect = document.getElementById('rankingStatusSelect');
    const ratingInput = document.getElementById('rankingRatingInput');
    if (!statusSelect || !ratingInput) return;

    const isToWatch = statusSelect.value.trim().toLowerCase() === 'to watch';
    if (isToWatch) {
        ratingInput.value = '';
        ratingInput.disabled = true;
        ratingInput.placeholder = 'Watch first';
    } else {
        ratingInput.disabled = false;
        ratingInput.placeholder = '1 - 10';
    }
}

function applyUserRankingState(rankingItem) {
    const summaryEl = document.getElementById('userRankingSummary');
    const statusSelect = document.getElementById('rankingStatusSelect');
    const ratingInput = document.getElementById('rankingRatingInput');
    const addBtn = document.getElementById('addToRankingBtn');

    if (!rankingItem) {
        if (summaryEl) summaryEl.classList.add('is-hidden');
        if (addBtn) addBtn.textContent = '+ Add to my ranking';
        syncRatingInputWithStatus();
        return;
    }

    if (statusSelect && rankingItem.watchStatus) {
        for (const opt of statusSelect.options) {
            if (opt.value.toLowerCase() === rankingItem.watchStatus.toLowerCase()) {
                opt.selected = true;
                break;
            }
        }
    }

    if (ratingInput) {
        ratingInput.value = (rankingItem.rating !== null && rankingItem.rating !== undefined) ? rankingItem.rating : '';
    }

    syncRatingInputWithStatus();

    if (addBtn) {
        addBtn.textContent = 'Update ranking';
    }

    if (summaryEl) {
        summaryEl.replaceChildren();
        const statusBadge = document.createElement('span');
        statusBadge.className = 'user-ranking-pill';
        statusBadge.textContent = `In your ranking • ${rankingItem.watchStatus}`;
        summaryEl.appendChild(statusBadge);

        if (rankingItem.rating !== null && rankingItem.rating !== undefined) {
            const ratingBadge = document.createElement('span');
            ratingBadge.className = 'user-ranking-pill is-rating';
            ratingBadge.textContent = `Your rating: ★ ${rankingItem.rating}/10`;
            summaryEl.appendChild(ratingBadge);
        }

        summaryEl.classList.remove('is-hidden');
    }
}

async function loadExistingMovieRanking(movieId) {
    if (!getCurrentUser()) return;
    try {
        const res = await authFetch(`${RANKING_API_URL}/by-tmdb?tmdbId=${encodeURIComponent(movieId)}&mediaType=Movie`);
        if (res.status === 204 || !res.ok) {
            applyUserRankingState(null);
            return;
        }
        const item = await res.json();
        applyUserRankingState(item);
    } catch {
        // Ignore temporary error.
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
        const [response] = await Promise.all([
            fetch(`${MOVIES_API_URL}/${movieId}`),
            loadExistingMovieRanking(movieId)
        ]);
        if (!response.ok) {
            throw new Error('Movie not found');
        }
        const movie = await response.json();
        renderMovieDetails(movie);
    } catch {
        showDetailsError('Unable to load movie details right now. Please try again later.', 'Back to movies', 'movies.html');
    }
}

function initAddToRanking() {
    const addBtn = document.getElementById('addToRankingBtn');
    const statusSelect = document.getElementById('rankingStatusSelect');
    const ratingInput = document.getElementById('rankingRatingInput');

    if (!addBtn) return;

    if (statusSelect) {
        statusSelect.addEventListener('change', syncRatingInputWithStatus);
    }
    syncRatingInputWithStatus();

    addBtn.addEventListener('click', async () => {
        if (!currentMovie) return;

        const currentUser = getCurrentUser();
        if (!currentUser) {
            showRankingStatus('Please sign in to add to ranking.', true);
            setTimeout(() => {
                window.location.href = 'login.html';
            }, 1500);
            return;
        }

        const selectedStatus = statusSelect ? statusSelect.value : 'To Watch';
        const isToWatch = selectedStatus.trim().toLowerCase() === 'to watch';
        let parsedRating = null;

        if (!isToWatch && ratingInput && ratingInput.value.trim() !== '') {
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

            const savedItem = await res.json();
            localStorage.setItem('movielist_ranking_updated_at', String(Date.now()));
            applyUserRankingState(savedItem);
            showRankingStatus('Saved to ranking!', false);
        } catch (err) {
            showRankingStatus(err.message || 'Failed to add to ranking.', true);
        }
    });
}

function init() {
    initAddToRanking();
    fetchMovieDetails();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}
