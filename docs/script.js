(function () {
    const starfield = document.getElementById('starfield');
    if (starfield) {
        const fragment = document.createDocumentFragment();
        const starCount = 70;
        for (let i = 0; i < starCount; i++) {
            const star = document.createElement('span');
            star.className = 'star';
            const size = (Math.random() * 1.8 + 0.6).toFixed(2);
            star.style.width = `${size}px`;
            star.style.height = `${size}px`;
            star.style.left = `${(Math.random() * 100).toFixed(2)}%`;
            star.style.top = `${(Math.random() * 100).toFixed(2)}%`;
            star.style.animationDelay = `${(Math.random() * 4).toFixed(2)}s`;
            star.style.animationDuration = `${(Math.random() * 3 + 3).toFixed(2)}s`;
            fragment.appendChild(star);
        }
        starfield.appendChild(fragment);
    }

    const menuToggle = document.getElementById('menuToggle');
    const mobileMenu = document.getElementById('mobileMenu');
    if (menuToggle && mobileMenu) {
        menuToggle.addEventListener('click', () => {
            const isOpen = !mobileMenu.hasAttribute('hidden');
            if (isOpen) {
                mobileMenu.setAttribute('hidden', '');
                menuToggle.setAttribute('aria-expanded', 'false');
            } else {
                mobileMenu.removeAttribute('hidden');
                menuToggle.setAttribute('aria-expanded', 'true');
            }
        });

        mobileMenu.querySelectorAll('a').forEach((link) => {
            link.addEventListener('click', () => {
                mobileMenu.setAttribute('hidden', '');
                menuToggle.setAttribute('aria-expanded', 'false');
            });
        });
    }

    const copyBtn = document.getElementById('copyBtn');
    const deployCmd = document.getElementById('deployCmd');
    if (copyBtn && deployCmd) {
        copyBtn.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(deployCmd.textContent.trim());
                const prev = copyBtn.textContent;
                copyBtn.textContent = 'Copiado';
                setTimeout(() => { copyBtn.textContent = prev; }, 1800);
            } catch {
                copyBtn.textContent = 'Error';
                setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1800);
            }
        });
    }
})();
