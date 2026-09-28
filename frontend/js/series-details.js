const API_BASE_URL = 'http://localhost:5131/api/series';

function renderSeriesDetails(series) {
    const container = document.getElementById('seriesDetailsContainer');
    if (!container) return;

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

    const posterSrc = posterPath 
        ? 'https://image.tmdb.org/t/p/w500' + posterPath 
        : 'https://placehold.co/500x750/2D3354/D8E3ED?text=' + encodeURIComponent(title);

    let genresHtml = '';
    if (series.genres && series.genres.length > 0) {
        genresHtml = series.genres.map(g => `<span class="genre-tag">${g.name}</span>`).join('');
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

    let castHtml = '';
    if (series.credits && series.credits.cast && series.credits.cast.length > 0) {
        const topCast = series.credits.cast.slice(0, 8);
        castHtml = `
            <div class="cast-section">
                <h2>Top Cast</h2>
                <div class="cast-grid">
                    ${topCast.map(actor => {
                        const photoPath = actor.profile_path || actor.profilePath;
                        const avatarHtml = photoPath
                            ? `<img src="https://image.tmdb.org/t/p/w185${photoPath}" alt="${actor.name}" class="cast-avatar">`
                            : `<div class="cast-avatar-placeholder">${actor.name.charAt(0)}</div>`;
                        return `
                            <div class="cast-card">
                                ${avatarHtml}
                                <div class="cast-name">${actor.name}</div>
                                <div class="cast-character">${actor.character || 'Actor'}</div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="movie-details-hero">
            <div class="movie-poster-box">
                <img src="${posterSrc}" alt="${title}" class="movie-poster-large">
            </div>

            <div class="movie-info-panel">
                <div class="movie-header-group">
                    <h1 class="movie-title">${title}</h1>
                    <div class="movie-meta-row">
                        <span class="movie-year">${year}</span>
                        <span class="movie-dot">•</span>
                        <span class="movie-runtime">${seasonsInfo}</span>
                        <span class="movie-dot">•</span>
                        <span class="movie-rating-badge">${rating} / 10 (${votes} votes)</span>
                    </div>
                </div>

                <div class="movie-genres-row">
                    ${genresHtml}
                </div>

                <div class="movie-director">
                    <strong>Creator:</strong> <span>${creatorName}</span>
                </div>

                <div class="movie-actions-row">
                    <select id="rankingStatusSelect" class="add-to-ranking-select">
                        <option value="Watching">Watching</option>
                        <option value="Completed">Completed</option>
                        <option value="To Watch" selected>To Watch</option>
                        <option value="Dropped">Dropped</option>
                    </select>
                    <input type="number" id="rankingRatingInput" class="add-to-ranking-rating" placeholder="Rating (1-10)" min="1" max="10" step="0.1">
                    <button id="addToRankingBtn" class="add-to-ranking-btn">+ Add to my ranking</button>
                    <span id="rankingStatusMsg" class="ranking-status-msg" style="display: none;">Added to ranking!</span>
                </div>

                <div class="movie-synopsis-section">
                    <h3>Overview</h3>
                    <p>${overview}</p>
                </div>
            </div>
        </div>

        ${castHtml}
    `;

    const addBtn = document.getElementById('addToRankingBtn');
    const msg = document.getElementById('rankingStatusMsg');
    const statusSelect = document.getElementById('rankingStatusSelect');
    const ratingInput = document.getElementById('rankingRatingInput');
    if (addBtn && msg) {
        addBtn.addEventListener('click', async function() {
            const currentUser = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
            if (!currentUser) {
                msg.textContent = 'Please sign in to add to ranking.';
                msg.style.color = '#EF4444';
                msg.style.display = 'inline-block';
                setTimeout(function() {
                    window.location.href = 'login.html';
                }, 1500);
                return;
            }

            const selectedStatus = statusSelect ? statusSelect.value : 'To Watch';
            let parsedRating = null;
            if (ratingInput && ratingInput.value.trim() !== '') {
                const val = parseFloat(ratingInput.value.trim());
                if (isNaN(val) || val < 1 || val > 10) {
                    msg.textContent = 'Rating must be between 1 and 10.';
                    msg.style.color = '#EF4444';
                    msg.style.display = 'inline-block';
                    setTimeout(function() {
                        msg.style.display = 'none';
                    }, 2500);
                    return;
                }
                parsedRating = Math.round(val * 10) / 10;
            }

            try {
                const res = await fetch('http://localhost:5131/api/ranking', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        userId: currentUser.id,
                        title: title,
                        poster: posterSrc,
                        year: firstAirDate ? parseInt(firstAirDate.split('-')[0], 10) : null,
                        watchStatus: selectedStatus,
                        rating: parsedRating
                    })
                });

                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(errText || 'Failed to add to ranking');
                }

                msg.textContent = 'Added to ranking!';
                msg.style.color = '#A3E635';
                msg.style.display = 'inline-block';
            } catch (err) {
                msg.textContent = err.message || 'Failed to add to ranking.';
                msg.style.color = '#EF4444';
                msg.style.display = 'inline-block';
            }
            setTimeout(function() {
                msg.style.display = 'none';
            }, 2500);
        });
    }
}

async function fetchSeriesDetails() {
    const container = document.getElementById('seriesDetailsContainer');
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const seriesId = params.get('id');

    if (!seriesId) {
        container.innerHTML = `
            <div class="movie-error">
                <p>No series specified.</p>
                <a href="series.html" class="btn-primary" style="display: inline-block; margin-top: 15px;">Browse series</a>
            </div>
        `;
        return;
    }

    try {
        const response = await fetch(`${API_BASE_URL}/${seriesId}`);
        if (!response.ok) {
            throw new Error('Series not found');
        }
        const series = await response.json();
        renderSeriesDetails(series);
    } catch (err) {
        container.innerHTML = `
            <div class="movie-error">
                <p>Unable to load series details. Please ensure the backend is running on http://localhost:5131.</p>
                <a href="series.html" class="btn-primary" style="display: inline-block; margin-top: 15px;">Back to series</a>
            </div>
        `;
    }
}

document.addEventListener('DOMContentLoaded', function() {
    fetchSeriesDetails();
});
