import { API_ENDPOINTS } from './config.js';
import './auth.js';
import './header.js';
import { initBrowsePage } from './cards.js';

initBrowsePage({
    apiUrl: API_ENDPOINTS.movies,
    mediaType: 'movie',
    genreFilterId: 'movieGenreFilter',
    excludeAnimationId: 'movieExcludeAnimation',
    sortSelectId: 'movieSortSelect',
    yearFromId: 'yearFrom',
    yearToId: 'yearTo',
    minVotesForTopRated: 1000,
    loadingText: 'Loading movies...',
    emptyText: 'No movies match the criteria...',
    errorText: 'Unable to load movies right now. Please try again in a moment.'
});
