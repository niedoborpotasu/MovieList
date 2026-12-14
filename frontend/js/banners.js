import { API_ENDPOINTS } from './config.js';

const FALLBACK_BANNER = 'img/banner.png';
const DEFAULT_INTERVAL_MS = 60000;
const FADE_DURATION_MS = 380;

let cachedBannersPromise = null;

function shuffleArray(items) {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function preloadImage(src) {
    return new Promise((resolve) => {
        const loader = new Image();
        loader.onload = () => resolve(true);
        loader.onerror = () => resolve(false);
        loader.src = src;
    });
}

async function fetchAvailableBanners() {
    if (!cachedBannersPromise) {
        cachedBannersPromise = fetch(API_ENDPOINTS.banners)
            .then((res) => (res.ok ? res.json() : []))
            .then((list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x.trim()) : []))
            .catch(() => []);
    }
    return cachedBannersPromise;
}

export function startBannerRotation(imgElement, options = {}) {
    if (!imgElement) {
        return { next() {}, stop() {} };
    }

    const intervalMs = options.intervalMs || DEFAULT_INTERVAL_MS;
    const onBannerChange = typeof options.onBannerChange === 'function' ? options.onBannerChange : null;
    const nextButton = options.nextButton || null;

    let stopped = false;
    let intervalId = null;
    let fadeTimeoutId = null;
    let deck = [];
    let currentIndex = 0;

    function getNextBannerSrc() {
        if (deck.length === 0) return FALLBACK_BANNER;
        currentIndex++;
        if (currentIndex >= deck.length) {
            const lastShown = deck[deck.length - 1];
            deck = shuffleArray(deck);
            if (deck.length > 1 && deck[0] === lastShown) {
                [deck[0], deck[1]] = [deck[1], deck[0]];
            }
            currentIndex = 0;
        }
        return deck[currentIndex];
    }

    async function showBanner(src, animate) {
        if (stopped) return;
        const ok = await preloadImage(src);
        if (stopped) return;

        const targetSrc = ok ? src : FALLBACK_BANNER;

        if (!animate) {
            imgElement.src = targetSrc;
            imgElement.classList.remove('is-loading', 'is-fading');
            if (onBannerChange) onBannerChange(targetSrc);
            return;
        }

        imgElement.classList.add('is-fading');
        clearTimeout(fadeTimeoutId);
        fadeTimeoutId = setTimeout(() => {
            if (stopped) return;
            imgElement.src = targetSrc;
            imgElement.classList.remove('is-loading', 'is-fading');
            if (onBannerChange) onBannerChange(targetSrc);
        }, FADE_DURATION_MS);
    }

    function scheduleInterval() {
        if (intervalId !== null) {
            clearInterval(intervalId);
            intervalId = null;
        }
        if (stopped || deck.length <= 1) return;

        intervalId = setInterval(() => {
            if (stopped || document.hidden) return;
            advance(false);
        }, intervalMs);
    }

    function advance(resetTimer = true) {
        if (stopped || deck.length <= 1) return;
        const nextSrc = getNextBannerSrc();
        showBanner(nextSrc, true);
        const lookaheadIndex = (currentIndex + 1) % deck.length;
        preloadImage(deck[lookaheadIndex]);
        if (resetTimer) {
            scheduleInterval();
        }
    }

    const handleNextClick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        advance(true);
    };

    if (nextButton) {
        nextButton.classList.add('is-hidden');
        nextButton.addEventListener('click', handleNextClick);
    }

    async function init() {
        const banners = await fetchAvailableBanners();
        if (stopped) return;

        if (banners.length === 0) {
            await showBanner(FALLBACK_BANNER, false);
            return;
        }

        deck = shuffleArray(banners);
        currentIndex = 0;
        await showBanner(deck[0], false);
        if (stopped) return;

        if (deck.length > 1) {
            preloadImage(deck[1]);
            if (nextButton) {
                nextButton.classList.remove('is-hidden');
            }
            scheduleInterval();
        }
    }

    init();

    return {
        next() {
            advance(true);
        },
        stop() {
            stopped = true;
            if (intervalId !== null) {
                clearInterval(intervalId);
                intervalId = null;
            }
            if (fadeTimeoutId !== null) {
                clearTimeout(fadeTimeoutId);
                fadeTimeoutId = null;
            }
            if (nextButton) {
                nextButton.removeEventListener('click', handleNextClick);
                nextButton.classList.add('is-hidden');
            }
            imgElement.classList.remove('is-loading', 'is-fading');
        }
    };
}
