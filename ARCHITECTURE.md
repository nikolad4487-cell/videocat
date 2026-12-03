# Arhitektura

- `src/` sadrži React uređivač i lokalizaciju. Postavke teme i jezika spremaju se lokalno.
- `src-tauri/src/` sadrži Rust naredbe za analizu, projektne datoteke i izvoz. Svaki isječak zapisuje izvornu putanju i raspon vremena u sekundama.
- Verzija 1 formata .videocat zapisuje uređivanje kao JSON. Izvorni mediji ostaju na disku. Buduća verzija treba uvesti trake i migraciju formata.
- Pregled dekodira odabrani isječak u WebViewu. Izvoz normalizira isječke na jednake video i audio parametre, a zatim ih spaja. Privremene se datoteke brišu nakon završetka ili pogreške.
- Pregled i izvoz trebaju prije naprednih efekata prijeći na isti model vremenske crte i kompozicije. MLT nije uključen. Prvi slijed obrađuje FFmpeg.
- `.github/workflows/` sadrži Windows izgradnju.
