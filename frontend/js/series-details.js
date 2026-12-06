const SERIES_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.series) || 'http://localhost:5131/api/series';
const RANKING_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.ranking) || 'http://localhost:5131/api/ranking';

let currentSeries = null;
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

function createEpisodeCard(ep) {
    const template = document.getElementById('episodeCardTemplate');
    if (!template) return document.createElement('div');

    const card = template.content.firstElementChild.cloneNode(true);
    const stillImg = card.querySelector('.episode-still');
    const stillPlaceholder = card.querySelector('.episode-still-placeholder');
    const titleEl = card.querySelector('.episode-title');
    const ratingEl = card.querySelector('.episode-rating');
    const airDateEl = card.querySelector('.episode-air-date');
    const runtimeEl = card.querySelector('.episode-runtime');
    const overviewEl = card.querySelector('.episode-overview');

    const epNumber = ep.episode_number !== undefined ? ep.episode_number : (ep.episodeNumber || 1);
    const epName = ep.name || ep.title || `Episode ${epNumber}`;
    const stillPath = ep.still_path || ep.stillPath;
    const voteAvg = ep.vote_average !== undefined ? ep.vote_average : ep.voteAverage;
    const airDate = ep.air_date || ep.airDate;
    const runtime = ep.runtime;

    if (titleEl) {
        titleEl.textContent = `${epNumber}. ${epName}`;
    }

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

    if (airDateEl) {
        airDateEl.textContent = airDate ? airDate : 'Air date: N/A';
    }

    if (runtimeEl) {
        runtimeEl.textContent = runtime ? `${runtime} min` : '';
    }

    if (overviewEl) {
        overviewEl.textContent = ep.overview || 'No overview available for this episode.';
    }

    return card;
}

function createSeasonItem(seriesId, season) {
    const template = document.getElementById('seasonItemTemplate');
    if (!template) return document.createElement('div');

    const item = template.content.firstElementChild.cloneNode(true);
    const headerBtn = item.querySelector('.season-header');
    const nameEl = item.querySelector('.season-name');
    const metaEl = item.querySelector('.season-meta');
    const contentEl = item.querySelector('.season-episodes');
    const loadingEl = item.querySelector('.season-loading');
    const errorEl = item.querySelector('.season-error');
    const episodesList = item.querySelector('.episodes-list');

    const seasonNum = season.season_number !== undefined ? season.season_number : season.seasonNumber;
    const seasonName = season.name || `Season ${seasonNum}`;
    const epCount = season.episode_count !== undefined ? season.episode_count : (season.episodeCount || 0);
    const airDate = season.air_date || season.airDate;
    const airYear = airDate ? airDate.split('-')[0] : '';

    if (nameEl) {
        nameEl.textContent = seasonName;
    }

    if (metaEl) {
        const metaParts = [];
        if (epCount > 0) metaParts.push(`${epCount} eps`);
        if (airYear) metaParts.push(airYear);
        metaEl.textContent = metaParts.join(' • ');
    }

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
                                episodesList.appendChild(createEpisodeCard(ep));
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
        ? 'https://image.tmdb.org/t/p/w500' + posterPath 
        : 'https://placehold.co/500x750/2D3354/D8E3ED?text=' + encodeURIComponent(title);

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
        creatorName = series.created_by.map(c => c.name).join(', ');
    } else if (series.credits && series.credits.crew) {
        const creator = series.credits.crew.find(c => c.job && (c.job.toLowerCase() === 'creator' || c.job.toLowerCase() === 'executive producer'));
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

async function fetchSeriesDetails() {
    const params = new URLSearchParams(window.location.search);
    const seriesId = params.get('id');

    if (!seriesId) {
        showDetailsError('No series specified.', 'Browse series', 'series.html');
        return;
    }

    try {
        const response = await fetch(`${SERIES_API_URL}/${seriesId}`);
        if (!response.ok) {
            throw new Error('Series not found');
        }
        const series = await response.json();
        renderSeriesDetails(series);
    } catch {
        showDetailsError('Unable to load series details. Please ensure the backend is running on http://localhost:5131.', 'Back to series', 'series.html');
    }
}

function initAddToRanking() {
    const addBtn = document.getElementById('addToRankingBtn');
    const statusSelect = document.getElementById('rankingStatusSelect');
    const ratingInput = document.getElementById('rankingRatingInput');

    if (!addBtn) return;

    addBtn.addEventListener('click', async () => {
        if (!currentSeries) return;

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

        const title = currentSeries.name || currentSeries.title || 'Series';
        const firstAirDate = currentSeries.first_air_date || currentSeries.firstAirDate;
        const yearVal = firstAirDate ? parseInt(firstAirDate.split('-')[0], 10) : null;

        try {
            const res = await authFetch(RANKING_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tmdbId: currentSeries.id,
                    title: title,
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

            showRankingStatus('Added to ranking!', false);
        } catch (err) {
            showRankingStatus(err.message || 'Failed to add to ranking.', true);
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initAddToRanking();
    fetchSeriesDetails();
});
