import './auth.js';
import './header.js';

function initFriendsPage() {
    const searchInput = document.getElementById('friendsSearchInput');
    const noFriendsMsg = document.getElementById('noFriendsFound');
    const cards = document.querySelectorAll('.friend-card-full');

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            const filterVal = searchInput.value.toLowerCase().trim();
            let visibleCount = 0;

            for (const card of cards) {
                const name = card.getAttribute('data-name') ? card.getAttribute('data-name').toLowerCase() : '';
                const text = card.textContent.toLowerCase();

                const isVisible = !filterVal || name.includes(filterVal) || text.includes(filterVal);
                card.classList.toggle('is-hidden', !isVisible);
                if (isVisible) {
                    visibleCount++;
                }
            }

            if (noFriendsMsg) {
                noFriendsMsg.classList.toggle('is-hidden', visibleCount > 0);
            }
        });
    }

    const tabButtons = document.querySelectorAll('.friends-tab-btn');
    for (const btn of tabButtons) {
        btn.addEventListener('click', () => {
            for (const b of tabButtons) {
                b.classList.remove('active');
            }
            btn.classList.add('active');
        });
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFriendsPage, { once: true });
} else {
    initFriendsPage();
}
