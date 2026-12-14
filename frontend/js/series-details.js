import { API_ENDPOINTS } from './config.js';
import { getCurrentUser, authFetch } from './auth.js';
import './header.js';
import { createCastCard } from './cards.js';

const SERIES_API_URL = API_ENDPOINTS.series;
const RANKING_API_URL = API_ENDPOINTS.ranking;
const EPISODES_API_URL = API_ENDPOINTS.episodes;

let currentSeries = null;
let currentPosterSrc = '';
let statusMsgTimeout = null;
const seasonRatingsMap = new Map();
const episodeRatingsMap = new Map();
const seasonProgressUpdaters = new Map();

function episodeKey(seasonNumber, episodeNumber) {
    return `${seasonNumber}:${episodeNumber}`;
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

function showEpisodeStatus(el, text, isError) {
    if (!el) return;
    el.textContent = text;
    el.className = `episode-save-status is-visible ${isError ? 'error' : 'success'}`;
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
        el.classList.remove('is-visible');
    }, 2000);
}

async function loadUserEpisodeRatings(seriesId) {
    seasonRatingsMap.clear();
    episodeRatingsMap.clear();
    if (!getCurrentUser()) return;

    try {
        const res = await authFetch(`${EPISODES_API_URL}/${seriesId}/progress`);
        if (!res.ok) return;
        const data = await res.json();
        for (const s of (data.seasons || [])) {
            if (s.rating !== null && s.rating !== undefined) {
                seasonRatingsMap.set(s.seasonNumber, s.rating);
            }
        }
        for (const ep of (data.episodes || [])) {
            episodeRatingsMap.set(episodeKey(ep.seasonNumber, ep.episodeNumber), ep);
        }
    } catch {
        // Ratings remain empty on temporary error.
    }
}

async function saveSeasonRating(seriesId, seasonNum, rating) {
    const res = await authFetch(`${EPISODES_API_URL}/${seriesId}/season`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            seasonNumber: seasonNum,
            rating
        })
    });

    if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || 'Failed to save season rating.');
    }

    const saved = await res.json();
    if (saved.rating === null || saved.rating === undefined) {
        seasonRatingsMap.delete(seasonNum);
    } else {
        seasonRatingsMap.set(seasonNum, saved.rating);
    }

    const updateProgress = seasonProgressUpdaters.get(seasonNum);
    if (updateProgress) updateProgress();

    return saved;
}

async function saveEpisodeProgress(seriesId, seasonNum, epNum, isWatched, rating) {
    const res = await authFetch(`${EPISODES_API_URL}/${seriesId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            seasonNumber: seasonNum,
            episodeNumber: epNum,
            isWatched,
            rating
        })
    });

    if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || 'Failed to save episode.');
    }

    const saved = await res.json();
    const key = episodeKey(seasonNum, epNum);
    if (!saved.isWatched && (saved.rating === null || saved.rating === undefined)) {
        episodeRatingsMap.delete(key);
    } else {
        episodeRatingsMap.set(key, saved);
    }

    const updateProgress = seasonProgressUpdaters.get(seasonNum);
    if (updateProgress) updateProgress();

    return saved;
}

function createEpisodeCard(seriesId, seasonNum, ep) {
    const template = document.getElementById('episodeCardTemplate');
    const card = template.content.firstElementChild.cloneNode(true);
    const stillImg = card.querySelector('.episode-still');
    const stillPlaceholder = card.querySelector('.episode-still-placeholder');
    const titleEl = card.querySelector('.episode-title');
    const ratingEl = card.querySelector('.episode-rating');
    const airDateEl = card.querySelector('.episode-air-date');
    const runtimeEl = card.querySelector('.episode-runtime');
    const overviewEl = card.querySelector('.episode-overview');
    const watchedCb = card.querySelector('.episode-watched-cb');
    const ratingInput = card.querySelector('.episode-rating-input');
    const saveBtn = card.querySelector('.episode-save-btn');
    const saveStatus = card.querySelector('.episode-save-status');

    const epNumber = ep.episode_number !== undefined ? ep.episode_number : (ep.episodeNumber || 1);
    const epName = ep.name || ep.title || `Episode ${epNumber}`;
    const stillPath = ep.still_path || ep.stillPath;
    const voteAvg = ep.vote_average !== undefined ? ep.vote_average : ep.voteAverage;
    const airDate = ep.air_date || ep.airDate;
    const runtime = ep.runtime;

    if (titleEl) titleEl.textContent = `${epNumber}. ${epName}`;

    if (stillPath && stillImg) {
        stillImg.src = `https://image.tmdb.org/t/p/w300${stillPath}`;
        stillImg.alt = epName;
    } else if (stillImg && stillPlaceholder) {
        stillImg.classList.add('is-hidden');
        stillPlaceholder.textContent = `EP ${epNumber}`;
        stillPlaceholder.classList.remove('is-hidden');
    }

    if (ratingEl) {
        if (voteAvg !== undefined && voteAvg !== null && Number(voteAvg) > 0) {
            ratingEl.textContent = `★ ${Number(voteAvg).toFixed(1)}`;
            ratingEl.classList.remove('is-hidden');
        } else {
            ratingEl.classList.add('is-hidden');
        }
    }

    if (airDateEl) airDateEl.textContent = airDate || 'Air date: N/A';
    if (runtimeEl) runtimeEl.textContent = runtime ? `${runtime} min` : '';
    if (overviewEl) overviewEl.textContent = ep.overview || 'No overview available for this episode.';

    const existing = episodeRatingsMap.get(episodeKey(seasonNum, epNumber));
    if (watchedCb && existing) {
        watchedCb.checked = Boolean(existing.isWatched);
    }
    if (ratingInput && existing && existing.rating !== null && existing.rating !== undefined) {
        ratingInput.value = existing.rating;
    }

    async function handleSave() {
        const rawRating = ratingInput ? ratingInput.value.trim() : '';
        let parsedRating = null;
        if (rawRating !== '') {
            const val = parseFloat(rawRating);
            if (isNaN(val) || val < 1 || val > 10) {
                showEpisodeStatus(saveStatus, 'Rating: 1–10', true);
                return;
            }
            parsedRating = Math.round(val * 10) / 10;
        }

        const isWatched = watchedCb ? watchedCb.checked : false;
        if (saveBtn) saveBtn.disabled = true;

        try {
            const saved = await saveEpisodeProgress(seriesId, seasonNum, epNumber, isWatched, parsedRating);
            if (watchedCb) watchedCb.checked = Boolean(saved.isWatched);
            if (ratingInput) {
                ratingInput.value = (saved.rating !== null && saved.rating !== undefined) ? saved.rating : '';
            }
            showEpisodeStatus(saveStatus, 'Saved!', false);
        } catch (err) {
            showEpisodeStatus(saveStatus, err.message || 'Save failed', true);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', handleSave);
    }

    if (watchedCb) {
        watchedCb.addEventListener('change', async () => {
            if (!watchedCb.checked && ratingInput && ratingInput.value.trim() !== '') {
                ratingInput.value = '';
            }
            await handleSave();
        });
    }

    if (ratingInput) {
        ratingInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleSave();
            }
        });
    }

    return card;
}

function createSeasonItem(seriesId, season) {
    const template = document.getElementById('seasonItemTemplate');
    const item = template.content.firstElementChild.cloneNode(true);
    const headerBtn = item.querySelector('.season-header');
    const nameEl = item.querySelector('.season-name');
    const userRatingEl = item.querySelector('.season-user-rating');
    const progressEl = item.querySelector('.season-progress');
    const metaEl = item.querySelector('.season-meta');
    const contentEl = item.querySelector('.season-episodes');
    const seasonRatingInput = item.querySelector('.season-rating-input');
    const seasonRatingSaveBtn = item.querySelector('.season-rating-save-btn');
    const seasonRatingStatus = item.querySelector('.season-rating-status');
    const loadingEl = item.querySelector('.season-loading');
    const errorEl = item.querySelector('.season-error');
    const episodesList = item.querySelector('.episodes-list');

    const seasonNum = season.season_number !== undefined ? season.season_number : season.seasonNumber;
    const seasonName = season.name || `Season ${seasonNum}`;
    const epCount = season.episode_count !== undefined ? season.episode_count : (season.episodeCount || 0);
    const airDate = season.air_date || season.airDate;
    const airYear = airDate ? airDate.split('-')[0] : '';

    if (nameEl) nameEl.textContent = seasonName;

    if (metaEl) {
        const metaParts = [];
        if (epCount > 0) metaParts.push(`${epCount} eps`);
        if (airYear) metaParts.push(airYear);
        metaEl.textContent = metaParts.join(' • ');
    }

    const existingSeasonRating = seasonRatingsMap.get(seasonNum);
    if (seasonRatingInput && existingSeasonRating !== undefined) {
        seasonRatingInput.value = existingSeasonRating;
    }

    function updateProgressBadge() {
        if (userRatingEl) {
            const rating = seasonRatingsMap.get(seasonNum);
            if (rating !== undefined && rating !== null) {
                userRatingEl.textContent = `★ ${rating}/10`;
                userRatingEl.classList.remove('is-hidden');
            } else {
                userRatingEl.textContent = '';
                userRatingEl.classList.add('is-hidden');
            }
        }

        if (!progressEl) return;
        let watchedCount = 0;
        for (const entry of episodeRatingsMap.values()) {
            if (entry.seasonNumber === seasonNum && entry.isWatched) {
                watchedCount++;
            }
        }

        if (watchedCount > 0) {
            progressEl.textContent = epCount > 0 ? `${watchedCount}/${epCount} watched` : `${watchedCount} watched`;
            progressEl.classList.remove('is-hidden');
        } else {
            progressEl.textContent = '';
            progressEl.classList.add('is-hidden');
        }
    }

    async function handleSaveSeasonRating() {
        const raw = seasonRatingInput ? seasonRatingInput.value.trim() : '';
        let parsed = null;
        if (raw !== '') {
            const val = parseFloat(raw);
            if (isNaN(val) || val < 1 || val > 10) {
                showEpisodeStatus(seasonRatingStatus, 'Rating: 1–10', true);
                return;
            }
            parsed = Math.round(val * 10) / 10;
        }

        if (seasonRatingSaveBtn) seasonRatingSaveBtn.disabled = true;
        try {
            const saved = await saveSeasonRating(seriesId, seasonNum, parsed);
            if (seasonRatingInput) {
                seasonRatingInput.value = (saved.rating !== null && saved.rating !== undefined) ? saved.rating : '';
            }
            showEpisodeStatus(seasonRatingStatus, parsed === null ? 'Cleared!' : 'Saved!', false);
        } catch (err) {
            showEpisodeStatus(seasonRatingStatus, err.message || 'Save failed', true);
        } finally {
            if (seasonRatingSaveBtn) seasonRatingSaveBtn.disabled = false;
        }
    }

    if (seasonRatingSaveBtn) {
        seasonRatingSaveBtn.addEventListener('click', handleSaveSeasonRating);
    }

    if (seasonRatingInput) {
        seasonRatingInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleSaveSeasonRating();
            }
        });
    }

    seasonProgressUpdaters.set(seasonNum, updateProgressBadge);
    updateProgressBadge();

    let isLoaded = false;

    if (headerBtn && contentEl) {
        headerBtn.addEventListener('click', async () => {
            const isOpen = item.classList.toggle('is-open');
            contentEl.classList.toggle('is-hidden', !isOpen);

            if (isOpen && !isLoaded) {
                if (loadingEl) loadingEl.classList.remove('is-hidden');
                if (errorEl) errorEl.classList.add('is-hidden');

                try {
                    const response = await fetch(`${SERIES_API_URL}/${seriesId}/season/${seasonNum}`);
                    if (!response.ok) {
                        throw new Error('Failed to load season details');
                    }
                    const seasonDetails = await response.json();

                    if (episodesList) {
                        episodesList.replaceChildren();
                        const episodes = seasonDetails.episodes || [];
                        if (episodes.length === 0) {
                            const emptyMsg = document.createElement('p');
                            emptyMsg.className = 'season-empty-msg';
                            emptyMsg.textContent = 'No episodes listed for this season.';
                            episodesList.appendChild(emptyMsg);
                        } else {
                            for (const ep of episodes) {
                                episodesList.appendChild(createEpisodeCard(seriesId, seasonNum, ep));
                            }
                        }
                    }
                    isLoaded = true;
                } catch {
                    if (errorEl) errorEl.classList.remove('is-hidden');
                } finally {
                    if (loadingEl) loadingEl.classList.add('is-hidden');
                }
            }
        });
    }

    return item;
}

function renderSeriesDetails(series) {
    currentSeries = series;
    seasonProgressUpdaters.clear();

    const loadingEl = document.getElementById('seriesLoading');
    const errorEl = document.getElementById('seriesError');
    const heroEl = document.getElementById('seriesHero');
    const castSection = document.getElementById('seriesCastSection');
    const castGrid = document.getElementById('seriesCastGrid');
    const seasonsSection = document.getElementById('seriesSeasonsSection');
    const seasonsList = document.getElementById('seriesSeasonsList');

    if (!heroEl) return;

    const title = series.name || series.title || 'Series';
    document.title = `${title} - MovieList`;

    const posterPath = series.poster_path || series.posterPath;
    const firstAirDate = series.first_air_date || series.firstAirDate;
    const voteAvg = series.vote_average !== undefined ? series.vote_average : series.voteAverage;
    const voteCnt = series.vote_count !== undefined ? series.vote_count : series.voteCount;
    const overview = series.overview || 'No description available for this title.';

    const seasonsCount = series.number_of_seasons !== undefined ? series.number_of_seasons : (series.numberOfSeasons || 0);
    const episodesCount = series.number_of_episodes !== undefined ? series.number_of_episodes : (series.numberOfEpisodes || 0);
    const seasonsInfo = seasonsCount > 0
        ? `${seasonsCount} Season${seasonsCount > 1 ? 's' : ''} (${episodesCount} eps)`
        : (series.status || 'Series');

    const year = firstAirDate ? firstAirDate.split('-')[0] : 'N/A';
    const rating = voteAvg !== undefined && voteAvg !== null ? Number(voteAvg).toFixed(1) : 'N/A';
    const votes = voteCnt !== undefined && voteCnt !== null ? Number(voteCnt).toLocaleString() : '0';

    currentPosterSrc = posterPath
        ? `https://image.tmdb.org/t/p/w500${posterPath}`
        : `https://placehold.co/500x750/2D3354/D8E3ED?text=${encodeURIComponent(title)}`;

    const posterImg = document.getElementById('seriesPoster');
    if (posterImg) {
        posterImg.src = currentPosterSrc;
        posterImg.alt = title;
    }

    const titleEl = document.getElementById('seriesTitle');
    if (titleEl) titleEl.textContent = title;

    const yearEl = document.getElementById('seriesYear');
    if (yearEl) yearEl.textContent = year;

    const runtimeEl = document.getElementById('seriesRuntime');
    if (runtimeEl) runtimeEl.textContent = seasonsInfo;

    const ratingEl = document.getElementById('seriesRating');
    if (ratingEl) ratingEl.textContent = `${rating} / 10 (${votes} votes)`;

    const genresRow = document.getElementById('seriesGenres');
    if (genresRow) {
        genresRow.replaceChildren();
        if (series.genres && series.genres.length > 0) {
            for (const g of series.genres) {
                const tag = document.createElement('span');
                tag.className = 'genre-tag';
                tag.textContent = g.name;
                genresRow.appendChild(tag);
            }
        }
    }

    let creatorName = 'Not specified';
    if (series.created_by && series.created_by.length > 0) {
        creatorName = series.created_by.map((c) => c.name).join(', ');
    } else if (series.credits && series.credits.crew) {
        const creator = series.credits.crew.find((c) => c.job && (c.job.toLowerCase() === 'creator' || c.job.toLowerCase() === 'executive producer'));
        if (creator) {
            creatorName = creator.name;
        }
    }
    const creatorEl = document.getElementById('seriesCreator');
    if (creatorEl) creatorEl.textContent = creatorName;

    const overviewEl = document.getElementById('seriesOverview');
    if (overviewEl) overviewEl.textContent = overview;

    if (seasonsSection && seasonsList) {
        seasonsList.replaceChildren();
        if (series.seasons && series.seasons.length > 0) {
            const sortedSeasons = [...series.seasons].sort((a, b) => {
                const numA = a.season_number !== undefined ? a.season_number : a.seasonNumber;
                const numB = b.season_number !== undefined ? b.season_number : b.seasonNumber;
                return numA - numB;
            });
            for (const season of sortedSeasons) {
                seasonsList.appendChild(createSeasonItem(series.id, season));
            }
            seasonsSection.classList.remove('is-hidden');
        } else {
            seasonsSection.classList.add('is-hidden');
        }
    }

    if (castSection && castGrid) {
        castGrid.replaceChildren();
        if (series.credits && series.credits.cast && series.credits.cast.length > 0) {
            const topCast = series.credits.cast.slice(0, 8);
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

function showDetailsError(message, buttonText = 'Back to series', buttonHref = 'series.html') {
    const loadingEl = document.getElementById('seriesLoading');
    const errorEl = document.getElementById('seriesError');
    const errorText = document.getElementById('seriesErrorText');
    const heroEl = document.getElementById('seriesHero');
    const castSection = document.getElementById('seriesCastSection');
    const seasonsSection = document.getElementById('seriesSeasonsSection');

    if (loadingEl) loadingEl.classList.add('is-hidden');
    if (heroEl) heroEl.classList.add('is-hidden');
    if (castSection) castSection.classList.add('is-hidden');
    if (seasonsSection) seasonsSection.classList.add('is-hidden');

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

async function loadExistingSeriesRanking(seriesId) {
    if (!getCurrentUser()) return;
    try {
        const res = await authFetch(`${RANKING_API_URL}/by-tmdb?tmdbId=${encodeURIComponent(seriesId)}&mediaType=Series`);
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

async function fetchSeriesDetails() {
    const params = new URLSearchParams(window.location.search);
    const seriesId = params.get('id');

    if (!seriesId) {
        showDetailsError('No series specified.', 'Browse series', 'series.html');
        return;
    }

    try {
        const [seriesResponse] = await Promise.all([
            fetch(`${SERIES_API_URL}/${seriesId}`),
            loadUserEpisodeRatings(seriesId),
            loadExistingSeriesRanking(seriesId)
        ]);
        if (!seriesResponse.ok) {
            throw new Error('Series not found');
        }
        const series = await seriesResponse.json();
        renderSeriesDetails(series);
    } catch {
        showDetailsError('Unable to load series details right now. Please try again later.', 'Back to series', 'series.html');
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
        if (!currentSeries) return;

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

        const title = currentSeries.name || currentSeries.title || 'Series';
        const firstAirDate = currentSeries.first_air_date || currentSeries.firstAirDate;
        const yearVal = firstAirDate ? parseInt(firstAirDate.split('-')[0], 10) : null;

        try {
            const res = await authFetch(RANKING_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tmdbId: currentSeries.id,
                    title,
                    poster: currentPosterSrc,
                    year: yearVal,
                    watchStatus: selectedStatus,
                    rating: parsedRating,
                    mediaType: 'Series'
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
    fetchSeriesDetails();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}
