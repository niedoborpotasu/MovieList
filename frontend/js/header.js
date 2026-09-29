function updateHeaderAuth() {
    const navActions = document.querySelector('.nav-actions');
    if (!navActions) return;

    const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    navActions.replaceChildren();

    if (user) {
        const link = document.createElement('a');
        link.href = 'user.html';
        link.className = 'user-link';

        const img = document.createElement('img');
        img.src = (user && user.avatarUrl) ? user.avatarUrl : 'img/user_pfp.png';
        img.className = 'user-logo';
        img.alt = 'Profile';

        link.appendChild(img);
        navActions.appendChild(link);
    } else {
        const link = document.createElement('a');
        link.href = 'login.html';
        link.className = 'btn-signin';
        link.textContent = 'Sign In';
        navActions.appendChild(link);
    }

    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    const navLinks = document.querySelectorAll('.nav-links a');
    for (const link of navLinks) {
        if (link.getAttribute('href') === currentPage) {
            link.classList.add('active');
        } else {
            link.classList.remove('active');
        }
    }
}

async function loadHeader() {
    const headerElement = document.getElementById('main-header');
    if (!headerElement) return;

    try {
        const response = await fetch('header.html');
        if (!response.ok) {
            throw new Error(`Failed to load header: ${response.status}`);
        }
        const data = await response.text();
        headerElement.innerHTML = data;
        updateHeaderAuth();
    } catch (error) {
        console.error('Error loading header:', error);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    loadHeader();
});
