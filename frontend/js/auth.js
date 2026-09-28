function getCurrentUser() {
    var userJson = localStorage.getItem('currentUser');
    if (!userJson) {
        return null;
    }
    try {
        var user = JSON.parse(userJson);
        if (user) {
            var raw = JSON.stringify(user).toLowerCase();
            if (raw.includes('stark') || raw.includes('ironman')) {
                localStorage.removeItem('currentUser');
                return null;
            }
        }
        return user;
    } catch (e) {
        return null;
    }
}

function setCurrentUser(user) {
    localStorage.removeItem('loggedOut');
    localStorage.setItem('currentUser', JSON.stringify(user));
}

function logoutUser() {
    localStorage.removeItem('currentUser');
    localStorage.setItem('loggedOut', 'true');
    window.location.href = 'login.html';
}

function requireAuth() {
    var user = getCurrentUser();
    if (!user) {
        window.location.href = 'login.html';
    }
    return user;
}
