import { API_ENDPOINTS } from './config.js';
import './auth.js';
import './header.js';
import { initBrowsePage } from './cards.js';

initBrowsePage({
    apiUrl: API_ENDPOINTS.series,
    mediaType: 'series',
    genreFilterId: 'seriesGenreFilter',
    excludeAnimationId: 'seriesExcludeAnimation',
    sortSelectId: 'seriesSortSelect',
    yearFromId: 'seriesYearFrom',
    yearToId: 'seriesYearTo',
    minVotesForTopRated: 500,
    loadingText: 'Loading series...',
    emptyText: 'No series match the criteria...',
    errorText: 'Unable to load series right now. Please try again in a moment.'
});
