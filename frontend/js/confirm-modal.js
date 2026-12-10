let activeConfirmBackdrop = null;

export function showConfirmModal({
    title = 'Confirm action',
    message = 'Are you sure?',
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    danger = false,
    requireInputMatch = null,
    inputLabel = null
} = {}) {
    return new Promise((resolve) => {
        if (activeConfirmBackdrop) {
            activeConfirmBackdrop.remove();
            activeConfirmBackdrop = null;
        }

        const previousFocus = document.activeElement;

        const backdrop = document.createElement('div');
        backdrop.className = 'app-confirm-backdrop is-open';
        backdrop.setAttribute('aria-hidden', 'false');

        const dialog = document.createElement('div');
        dialog.className = 'app-confirm-modal';
        dialog.setAttribute('role', 'alertdialog');
        dialog.setAttribute('aria-modal', 'true');

        const heading = document.createElement('h3');
        heading.className = 'app-confirm-title';
        heading.textContent = title;

        const body = document.createElement('p');
        body.className = 'app-confirm-message';
        body.textContent = message;

        dialog.append(heading, body);

        let matchInput = null;
        if (requireInputMatch) {
            const inputWrap = document.createElement('div');
            inputWrap.className = 'app-confirm-input-wrap';

            const label = document.createElement('label');
            label.className = 'app-confirm-input-label';
            label.textContent = inputLabel || `Type "${requireInputMatch}" to confirm:`;

            matchInput = document.createElement('input');
            matchInput.type = 'text';
            matchInput.className = 'app-confirm-input';
            matchInput.placeholder = requireInputMatch;
            matchInput.autocomplete = 'off';

            inputWrap.append(label, matchInput);
            dialog.appendChild(inputWrap);
        }

        const actions = document.createElement('div');
        actions.className = 'app-confirm-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'app-confirm-cancel-btn';
        cancelBtn.textContent = cancelText;

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = `app-confirm-ok-btn ${danger ? 'is-danger' : ''}`.trim();
        confirmBtn.textContent = confirmText;

        if (requireInputMatch) {
            confirmBtn.disabled = true;
            matchInput.addEventListener('input', () => {
                confirmBtn.disabled = matchInput.value.trim() !== requireInputMatch;
            });
            matchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !confirmBtn.disabled) {
                    e.preventDefault();
                    cleanup(true);
                }
            });
        }

        actions.append(cancelBtn, confirmBtn);
        dialog.appendChild(actions);
        backdrop.appendChild(dialog);
        document.body.appendChild(backdrop);
        activeConfirmBackdrop = backdrop;

        function cleanup(result) {
            document.removeEventListener('keydown', onKeyDown);
            backdrop.remove();
            if (activeConfirmBackdrop === backdrop) {
                activeConfirmBackdrop = null;
            }
            if (previousFocus && typeof previousFocus.focus === 'function') {
                previousFocus.focus();
            }
            resolve(result);
        }

        function onKeyDown(e) {
            if (e.key === 'Escape') {
                cleanup(false);
            }
        }

        cancelBtn.addEventListener('click', () => cleanup(false));
        confirmBtn.addEventListener('click', () => {
            if (!confirmBtn.disabled) cleanup(true);
        });
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) {
                cleanup(false);
            }
        });
        document.addEventListener('keydown', onKeyDown);

        if (matchInput) {
            matchInput.focus();
        } else {
            cancelBtn.focus();
        }
    });
}
