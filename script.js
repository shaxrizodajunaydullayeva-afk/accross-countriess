(() => {
    "use strict";

    const COUNTRY_DATA_URL = "https://raw.githubusercontent.com/mledoze/countries/master/countries.json";
    const POPULATION_DATA_URL = "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&per_page=20000";
    const FAVORITES_KEY = "around-the-world-favorites-v1";
    const THEME_KEY = "around-the-world-theme-v1";
    const PAGE_SIZE = 12;
    const FALLBACK_PHOTOS = [
        "photo-1530789253388-582c481c54b0", "photo-1500530855697-b586d89ba3ee",
        "photo-1470770841072-f978cf4d019e", "photo-1464822759023-fed622ff2c3b",
        "photo-1518837695005-2083093ee35b", "photo-1470252649378-9c29740c9fa8",
        "photo-1501785888041-af3ef285b470", "photo-1519681393784-d120267933ba",
        "photo-1472396961693-142e6e269027", "photo-1469474968028-56623f02e42e"
    ];
    const COUNTRY_PHOTOS = {
        JPN: "photo-1493976040374-85c8e12f0c0e", ITA: "photo-1516483638261-f4dbaf036963",
        ISL: "photo-1476610182048-b716b8518aae", FRA: "photo-1511739001486-6bfe10ce785f",
        USA: "photo-1519501025264-65ba15a82390", IND: "photo-1564507592333-c60657eea523",
        EGY: "photo-1539650116574-75c0c6d73f6e", THA: "photo-1528181304800-259b08848526",
        AUS: "photo-1506973035872-a4ec16b8e8d9", GRC: "photo-1533105079780-92b9be482077",
        ARE: "photo-1512453979798-5ea266f8880c", BRA: "photo-1483729558449-99ef09a8c325",
        CHE: "photo-1531366936337-7c912a4589a7", NZL: "photo-1469521669194-babb45599def",
        ESP: "photo-1539037116277-4db20889f2d4", TUR: "photo-1524231757912-21f4fe3a7200",
        CAN: "photo-1503614472-8c93d56cd938", MEX: "photo-1512813195386-6cf811ad3542",
        IDN: "photo-1537996194471-e657df975ab4", ZAF: "photo-1484318571209-661cf29a69c3",
        NPL: "photo-1544735716-392fe2489ffa", CHN: "photo-1508804185872-d7badad00f7d",
        GBR: "photo-1513635269975-59663e0ac1ad", PER: "photo-1526392060635-9d6019884377"
    };

    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
    const state = { countries: [], filtered: [], favorites: new Set(), visibleCount: PAGE_SIZE, map: null, toastTimer: null, currentFact: null };
    const main = $("main");
    const detailView = document.createElement("section");
    detailView.className = "country-detail-view section-shell";
    detailView.id = "countryDetail";
    detailView.hidden = true;
    main.prepend(detailView);

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, character => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[character]);
    }

    function initializeDetailMap(country) {
        if (!window.L || !Array.isArray(country.latlng) || country.latlng.length < 2) return;
        const element = $("#countryDetailMap", detailView);
        if (!element) return;
        try {
            const map = L.map(element, { scrollWheelZoom: false, minZoom: 2 }).setView(country.latlng, 4);
            L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
                maxZoom: 18
            }).addTo(map);
            L.marker(country.latlng).addTo(map).bindPopup(`${escapeHtml(countryFlag(country))} ${escapeHtml(countryName(country))}`).openPopup();
            window.setTimeout(() => map.invalidateSize(), 100);
        } catch (error) {
            console.error(`Could not create the map for ${countryName(country)}.`, error);
            element.textContent = "The map could not be displayed.";
        }
    }

    function imageUrl(country, width = 720) {
        const code = country.cca3 || "";
        const photo = COUNTRY_PHOTOS[code] || FALLBACK_PHOTOS[(code.charCodeAt(0) + code.charCodeAt(1) + code.charCodeAt(2)) % FALLBACK_PHOTOS.length];
        return `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=${width}&q=80`;
    }

    function countryFlag(country) {
        const code = (country.cca2 || "").toUpperCase();
        if (code.length !== 2 || !/^[A-Z]{2}$/.test(code)) return "🌍";
        return String.fromCodePoint(...[...code].map(char => char.charCodeAt(0) + 127397));
    }

    function listValues(value) {
        if (Array.isArray(value)) return value.filter(Boolean);
        if (value && typeof value === "object") return Object.values(value).filter(Boolean);
        return [];
    }

    function currencyNames(country) {
        const currencies = country.currencies || {};
        return Object.entries(currencies).map(([code, currency]) => `${currency.name || code}${currency.symbol ? ` (${currency.symbol})` : ""}`);
    }

    function officialName(country) {
        return country.name?.official || country.name?.common || "Unknown country";
    }

    function countryName(country) {
        return country.name?.common || "Unknown country";
    }

    function normalizeCountry(country) {
        const code = country.cca2?.toLowerCase() || "";
        return {
            ...country,
            flags: {
                emoji: country.flag || "🌍",
                png: code ? `https://flagcdn.com/w320/${code}.png` : "",
                svg: code ? `https://flagcdn.com/${code}.svg` : ""
            },
            continents: country.region ? [country.region] : [],
            timezones: [],
            population: null,
            maps: {
                openStreetMaps: country.latlng?.length === 2
                    ? `https://www.openstreetmap.org/?mlat=${country.latlng[0]}&mlon=${country.latlng[1]}#map=5/${country.latlng[0]}/${country.latlng[1]}`
                    : ""
            }
        };
    }

    async function fetchPopulationData() {
        const response = await fetch(POPULATION_DATA_URL, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(`World Bank population data returned HTTP ${response.status}`);
        const payload = await response.json();
        if (!Array.isArray(payload) || !Array.isArray(payload[1])) throw new Error("World Bank returned an unexpected population data format.");
        const latestByCountry = new Map();
        for (const observation of payload[1]) {
            if (!observation.countryiso3code || !Number.isFinite(observation.value)) continue;
            const previous = latestByCountry.get(observation.countryiso3code);
            if (!previous || Number(observation.date) > Number(previous.year)) {
                latestByCountry.set(observation.countryiso3code, {
                    value: observation.value,
                    year: observation.date
                });
            }
        }
        state.countries.forEach(country => {
            const population = latestByCountry.get(country.cca3);
            if (population) {
                country.population = population.value;
                country.populationYear = population.year;
            }
        });
    }

    function formattedNumber(value) {
        return typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat("en").format(value) : "Not available";
    }

    function showToast(message) {
        const toast = $("#toast");
        toast.textContent = message;
        toast.classList.add("is-visible");
        clearTimeout(state.toastTimer);
        state.toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 3200);
    }

    function loadPreferences() {
        try {
            const storedTheme = localStorage.getItem(THEME_KEY);
            if (storedTheme === "dark" || storedTheme === "light") {
                document.documentElement.dataset.theme = storedTheme;
            }
        } catch (error) {
            console.error("Could not read the saved theme preference.", error);
        }

        try {
            const storedFavorites = JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
            if (Array.isArray(storedFavorites)) state.favorites = new Set(storedFavorites.filter(code => typeof code === "string"));
        } catch (error) {
            console.error("Could not read saved favorite countries.", error);
            showToast("Your saved places could not be loaded from this browser.");
        }
        updateFavoriteCount();
    }

    function saveFavorites() {
        try {
            localStorage.setItem(FAVORITES_KEY, JSON.stringify([...state.favorites]));
            updateFavoriteCount();
            renderFavorites();
        } catch (error) {
            console.error("Could not save favorite countries.", error);
            showToast("Favorites could not be saved. Check your browser storage settings.");
        }
    }

    function updateFavoriteCount() {
        $("#favoriteCount").textContent = String(state.favorites.size);
        $("#favoritesTotal").textContent = `${state.favorites.size} ${state.favorites.size === 1 ? "place" : "places"} saved`;
    }

    function setTheme(theme) {
        document.documentElement.dataset.theme = theme;
        $("#themeToggle").setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
        try {
            localStorage.setItem(THEME_KEY, theme);
        } catch (error) {
            console.error("Could not save the theme preference.", error);
            showToast("Your theme will reset when you close this tab.");
        }
    }

    function renderCountryCard(country, index = 0) {
        const name = countryName(country);
        const capital = listValues(country.capital)[0] || "No capital listed";
        const region = country.region || country.continents?.[0] || "World";
        return `<article class="country-card" style="animation-delay:${Math.min(index % PAGE_SIZE, 8) * 35}ms" data-code="${escapeHtml(country.cca3)}">
            <div class="country-card-image" data-open-country="${escapeHtml(country.cca3)}" role="button" tabindex="0" aria-label="Explore ${escapeHtml(name)}">
                <img src="${imageUrl(country, 560)}" alt="Travel landscape inspiration for ${escapeHtml(name)}" loading="lazy">
                <span class="country-flag" aria-label="${escapeHtml(name)} flag">${countryFlag(country)}</span>
                <button class="favorite-button${state.favorites.has(country.cca3) ? " is-favorite" : ""}" data-favorite="${escapeHtml(country.cca3)}" aria-label="${state.favorites.has(country.cca3) ? "Remove" : "Add"} ${escapeHtml(name)} ${state.favorites.has(country.cca3) ? "from" : "to"} favorites" aria-pressed="${state.favorites.has(country.cca3)}">${state.favorites.has(country.cca3) ? "♥" : "♡"}</button>
            </div>
            <div class="country-card-info" data-open-country="${escapeHtml(country.cca3)}" role="button" tabindex="0" aria-label="Explore ${escapeHtml(name)}">
                <div class="country-card-top"><h3>${escapeHtml(name)}</h3><span class="country-region">${escapeHtml(region)}</span></div>
                <div class="country-card-meta"><span>CAPITAL</span><strong>${escapeHtml(capital)}</strong></div>
            </div>
        </article>`;
    }

    function renderCountryGrid() {
        const grid = $("#countryGrid");
        const visible = state.filtered.slice(0, state.visibleCount);
        $("#resultsCount").textContent = `${state.filtered.length.toLocaleString("en")} ${state.filtered.length === 1 ? "country" : "countries"}${state.filtered.length !== state.countries.length ? " found" : ""}`;
        $("#clearFilters").hidden = !$("#countrySearch").value && !$("#continentFilter").value;
        grid.innerHTML = visible.length ? visible.map(renderCountryCard).join("") : '<div class="empty-results">No countries match that search. Try another name or continent.</div>';
        $("#loadMoreButton").hidden = state.visibleCount >= state.filtered.length;
    }

    function renderCountryOptions() {
        const options = state.countries.map(country => `<option value="${escapeHtml(country.cca3)}">${escapeHtml(countryName(country))}</option>`).join("");
        $("#battleCountryOne").insertAdjacentHTML("beforeend", options);
        $("#battleCountryTwo").insertAdjacentHTML("beforeend", options);
        const continents = [...new Set(state.countries.flatMap(country => country.continents || []))].sort((a, b) => a.localeCompare(b));
        $("#continentFilter").insertAdjacentHTML("beforeend", continents.map(continent => `<option value="${escapeHtml(continent)}">${escapeHtml(continent)}</option>`).join(""));
    }

    function renderPopular() {
        const preferred = ["JPN", "ITA", "ISL", "FRA", "USA", "GRC", "NZL", "THA"];
        const popular = preferred.map(code => state.countries.find(country => country.cca3 === code)).filter(Boolean);
        $("#popularGrid").innerHTML = popular.map(renderCountryCard).join("");
    }

    function filterCountries() {
        const query = $("#countrySearch").value.trim().toLocaleLowerCase();
        const continent = $("#continentFilter").value;
        const sort = $("#sortCountries").value;
        state.filtered = state.countries.filter(country => {
            const searchable = [
                countryName(country), officialName(country), ...listValues(country.capital),
                country.region, country.subregion, ...(country.continents || [])
            ].join(" ").toLocaleLowerCase();
            return (!query || searchable.includes(query)) && (!continent || country.continents?.includes(continent));
        });
        state.filtered.sort((a, b) => {
            if (sort === "za") return countryName(b).localeCompare(countryName(a));
            if (sort === "population") return (b.population || 0) - (a.population || 0);
            if (sort === "area") return (b.area || 0) - (a.area || 0);
            return countryName(a).localeCompare(countryName(b));
        });
        state.visibleCount = PAGE_SIZE;
        renderCountryGrid();
    }

    function renderFavorites() {
        const favorites = state.countries.filter(country => state.favorites.has(country.cca3));
        const grid = $("#favoritesGrid");
        if (!favorites.length) {
            grid.innerHTML = '<div class="empty-favorites"><span>♡</span><h3>Save a place for later.</h3><p>Tap the heart on any country that catches your eye. Your shortlist lives right here.</p><a href="#countries" class="text-link">Find somewhere <span>↗</span></a></div>';
            return;
        }
        grid.innerHTML = favorites.map(renderCountryCard).join("");
    }

    function makeFact(country) {
        const candidates = [];
        const capital = listValues(country.capital)[0];
        const neighbors = listValues(country.borders);
        const timezones = listValues(country.timezones);
        const languages = listValues(country.languages);
        if (capital) candidates.push({
            title: `${escapeHtml(countryName(country))}’s capital is ${escapeHtml(capital)}.`,
            explanation: `The capital city is listed in the live country record alongside ${escapeHtml(countryName(country))}’s other geographic details.`
        });
        if (neighbors.length) candidates.push({
            title: `${escapeHtml(countryName(country))} shares land borders with ${neighbors.length} ${neighbors.length === 1 ? "country" : "countries"}.`,
            explanation: "Each neighboring country is identified by its three-letter country code in the country data."
        });
        if (timezones.length > 1) candidates.push({
            title: `${escapeHtml(countryName(country))} spans ${timezones.length} listed time zones.`,
            explanation: `The country record lists the UTC offsets: ${escapeHtml(timezones.slice(0, 5).join(", "))}${timezones.length > 5 ? " and more" : ""}.`
        });
        if (languages.length) candidates.push({
            title: `${languages.length === 1 ? "One language is" : `${languages.length} languages are`} listed for ${escapeHtml(countryName(country))}.`,
            explanation: `${escapeHtml(languages.slice(0, 5).join(", "))}${languages.length > 5 ? " and more" : ""} appear in the country’s language data.`
        });
        if (country.area) candidates.push({
            title: `${escapeHtml(countryName(country))} covers ${formattedNumber(country.area)} square kilometres.`,
            explanation: "Area is reported in square kilometres in the REST Countries dataset."
        });
        if (!candidates.length) candidates.push({
            title: `${escapeHtml(officialName(country))} is the official name listed for ${escapeHtml(countryName(country))}.`,
            explanation: "Country names and geographic records are sourced live from REST Countries."
        });
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    function displayFact(country) {
        state.currentFact = country;
        const fact = makeFact(country);
        $("#dailyFactContent").innerHTML = `<span>${countryFlag(country)}</span><span><strong>${fact.title}</strong><small>${fact.explanation}</small></span>`;
        $("#dailyFactLink").href = `#country/${encodeURIComponent(country.cca3)}`;
    }

    function chooseDailyFact() {
        if (!state.countries.length) return;
        const todaySeed = Math.floor(Date.now() / 86400000);
        const index = todaySeed % state.countries.length;
        displayFact(state.countries[index]);
    }

    function mapPopup(country) {
        const flag = country.flags?.png || country.flags?.svg || "";
        return `<div class="map-popup"><div class="map-popup-title">${flag ? `<img src="${escapeHtml(flag)}" alt="">` : ""}<span>${escapeHtml(countryName(country))}</span></div><a href="#country/${encodeURIComponent(country.cca3)}">Open country details ↗</a></div>`;
    }

    function initializeMap() {
        const mapLoading = $("#mapLoading");
        if (!window.L) {
            mapLoading.innerHTML = "The map library did not load. Check your connection and refresh to try again.";
            return;
        }
        try {
            const map = L.map("worldMap", { scrollWheelZoom: false, worldCopyJump: true, minZoom: 2 }).setView([18, 12], 2);
            state.map = map;
            L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
                maxZoom: 18
            }).addTo(map);
            const markerStyle = { radius: 4, color: "#fff", weight: 1, fillColor: "#92c04d", fillOpacity: .88 };
            const markers = [];
            state.countries.forEach(country => {
                const coordinates = country.latlng;
                if (!Array.isArray(coordinates) || coordinates.length < 2 || !coordinates.every(Number.isFinite)) return;
                const marker = L.circleMarker(coordinates, markerStyle).addTo(map);
                marker.bindPopup(mapPopup(country));
                marker.bindTooltip(countryName(country), { direction: "top", offset: [0, -4] });
                markers.push(marker);
            });
            mapLoading.classList.add("is-hidden");
            window.setTimeout(() => map.invalidateSize(), 100);
            return markers;
        } catch (error) {
            console.error("Could not initialize the interactive map.", error);
            mapLoading.textContent = "The interactive map could not be displayed. Country browsing is still available below.";
        }
    }

    function textOrUnavailable(value) {
        return value || "Not listed";
    }

    function detailStat(label, value) {
        return `<div class="detail-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
    }

    function wikiLink(country, topic = "") {
        const query = topic ? `${countryName(country)} ${topic}` : countryName(country);
        return `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(query)}`;
    }

    async function renderCountryDetail(country) {
        main.classList.add("detail-mode");
        detailView.hidden = false;
        detailView.innerHTML = `<div class="detail-loading"><a class="detail-back" href="#countries">← Back to countries</a><div class="loading-card"><span class="loader"></span>Gathering ${escapeHtml(countryName(country))}’s details…</div></div>`;
        window.scrollTo({ top: 0, behavior: "smooth" });

        let summary = "";
        const wikiTitle = country.name?.common?.replace(/ /g, "_") || "";
        if (wikiTitle) {
            try {
                const response = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`, {
                    headers: { Accept: "application/json" }
                });
                if (!response.ok) throw new Error(`Wikipedia returned HTTP ${response.status}`);
                const data = await response.json();
                if (typeof data.extract === "string") summary = data.extract;
            } catch (error) {
                console.error(`Could not load the Wikipedia overview for ${countryName(country)}.`, error);
            }
        }

        const capital = listValues(country.capital).join(", ");
        const currencies = currencyNames(country).join(", ");
        const languages = listValues(country.languages).join(", ");
        const zones = listValues(country.timezones).join(", ");
        const continent = listValues(country.continents).join(", ") || country.region;
        const neighborNames = listValues(country.borders).map(code => state.countries.find(item => item.cca3 === code)).filter(Boolean).map(countryName);
        const mapUrl = country.maps?.openStreetMaps || `https://www.openstreetmap.org/search?query=${encodeURIComponent(countryName(country))}`;
        const facts = makeFact(country);
        const photoAlt = `Travel landscape inspiration for ${countryName(country)}`;
        const quickDetails = [
            ["Population", country.population ? `${formattedNumber(country.population)} (${country.populationYear})` : "Not listed"],
            ["Area", country.area ? `${formattedNumber(country.area)} km²` : "Not listed"],
            ["Capital", textOrUnavailable(capital)],
            ["Continent", textOrUnavailable(continent)],
            ["Currency", textOrUnavailable(currencies)],
            ["Languages", textOrUnavailable(languages)],
            ["Time zones", textOrUnavailable(zones)]
        ];
        const topicCards = [
            ["History", "Discover the history of this country."],
            ["Culture & traditions", "Explore cultural traditions and everyday life."],
            ["Traditional foods", "Find regional dishes and food traditions."],
            ["Landmarks & destinations", "Browse notable landmarks and places to visit."],
            ["Famous people", "Meet notable people associated with this country."]
        ];
        detailView.innerHTML = `
            <a class="detail-back" href="#countries">← Back to countries</a>
            <div class="detail-hero">
                <img src="${imageUrl(country, 1600)}" alt="${escapeHtml(photoAlt)}">
                <div class="detail-hero-shade"></div>
                <div class="detail-hero-content"><span>${countryFlag(country)} &nbsp; ${escapeHtml(textOrUnavailable(continent).toUpperCase())}</span><h1>${escapeHtml(countryName(country))}</h1><p>${escapeHtml(officialName(country))}</p></div>
                <button class="favorite-button detail-favorite${state.favorites.has(country.cca3) ? " is-favorite" : ""}" data-favorite="${escapeHtml(country.cca3)}" aria-label="${state.favorites.has(country.cca3) ? "Remove" : "Add"} ${escapeHtml(countryName(country))} ${state.favorites.has(country.cca3) ? "from" : "to"} favorites" aria-pressed="${state.favorites.has(country.cca3)}">${state.favorites.has(country.cca3) ? "♥" : "♡"}</button>
            </div>
            <div class="detail-layout">
                <div class="detail-main">
                    <div class="detail-section"><span class="section-kicker">GET TO KNOW THE PLACE</span><h2>${escapeHtml(countryName(country))}, <em>at a glance.</em></h2>
                        <div class="detail-stats">${quickDetails.map(([label, value]) => detailStat(label, value)).join("")}</div>
                    </div>
                    <div class="detail-section"><span class="section-kicker">A FIRST IMPRESSION</span><h2>The story of <em>${escapeHtml(countryName(country))}.</em></h2>
                        <p class="detail-prose">${summary ? escapeHtml(summary) : `Explore ${escapeHtml(countryName(country))} through its official name, geography and live country data above. For an editorial overview, see the linked reference.`}</p>
                        <a class="text-link" href="${wikiLink(country)}" target="_blank" rel="noopener noreferrer">Read more on Wikipedia <span>↗</span></a>
                    </div>
                    <div class="detail-section"><span class="section-kicker">A WORLD OF STORIES</span><h2>Go a little <em>deeper.</em></h2>
                        <div class="topic-grid">${topicCards.map(([topic, description]) => `<a class="topic-card" href="${wikiLink(country, topic)}" target="_blank" rel="noopener noreferrer"><span>${escapeHtml(topic)}</span><small>${escapeHtml(description)}</small><b>Explore ↗</b></a>`).join("")}</div>
                    </div>
                    <div class="detail-section"><span class="section-kicker">LAND, WEATHER & PLACE</span><h2>Geography & <em>climate.</em></h2>
                        <p class="detail-prose">${country.landlocked === true ? `${escapeHtml(countryName(country))} is recorded as landlocked. ` : country.landlocked === false ? `${escapeHtml(countryName(country))} is recorded as not landlocked. ` : ""}${country.area ? `Its reported area is ${formattedNumber(country.area)} square kilometres. ` : ""}Detailed climate classifications are not included in the live country dataset; climate can vary by region.</p>
                        <a class="text-link" href="${wikiLink(country, "geography and climate")}" target="_blank" rel="noopener noreferrer">Explore geography & climate <span>↗</span></a>
                    </div>
                    <div class="detail-section"><span class="section-kicker">A VERIFIED LITTLE DETAIL</span><div class="detail-fact"><span>✳</span><p>${facts.title}<small>${facts.explanation}</small></p></div></div>
                    <div class="detail-section"><span class="section-kicker">NEARBY COUNTRIES</span><h2>Who’s <em>next door?</em></h2>
                        <p class="detail-prose">${neighborNames.length ? `Shares land borders with ${neighborNames.map(escapeHtml).join(", ")}.` : country.landlocked === false ? "The live country record does not list neighboring countries." : "No land-border neighbors are listed in the live country record."}</p>
                    </div>
                </div>
                <aside class="detail-aside"><div class="detail-map-card"><span class="section-kicker">FIND IT ON THE MAP</span><div id="countryDetailMap" class="country-detail-map" aria-label="Interactive map showing ${escapeHtml(countryName(country))}"></div><a class="button button-dark" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">Open map in OpenStreetMap <span>↗</span></a></div>
                    <div class="detail-aside-card"><span class="section-kicker">TRAVEL NOTES</span><h3>Keep exploring.</h3><p>Use the live country facts as a starting point, then check current travel guidance before planning a visit.</p><a class="text-link" href="https://www.gov.uk/foreign-travel-advice" target="_blank" rel="noopener noreferrer">Official travel advice <span>↗</span></a></div>
                </aside>
            </div>
            <div class="detail-related"><div class="section-heading"><div><span class="section-kicker">THE WORLD IS CONNECTED</span><h2>Keep your <em>curiosity going.</em></h2></div><a href="#countries" class="text-link">All countries <span>↗</span></a></div><div class="country-grid">${state.countries.filter(item => item.cca3 !== country.cca3 && item.continents?.some(value => country.continents?.includes(value))).slice(0, 4).map(renderCountryCard).join("")}</div></div>`;
        initializeDetailMap(country);
        if (!summary) {
            const overview = $(".detail-main .detail-section:nth-child(2) .text-link", detailView);
            overview.insertAdjacentHTML("beforebegin", '<small class="data-note">Editorial overview could not be loaded right now. The country facts above remain available.</small>');
        }
    }

    function exitCountryDetail() {
        main.classList.remove("detail-mode");
        detailView.hidden = true;
    }

    function renderBattle() {
        const left = state.countries.find(country => country.cca3 === $("#battleCountryOne").value);
        const right = state.countries.find(country => country.cca3 === $("#battleCountryTwo").value);
        if (!left || !right) {
            $("#battleResults").innerHTML = '<div class="battle-empty"><span>✳</span><p>The best kind of comparison<br>starts with a little curiosity.</p></div>';
            return;
        }
        if (left.cca3 === right.cca3) {
            $("#battleResults").innerHTML = '<div class="battle-empty"><span>↔</span><p>Choose two different countries<br>to see how they compare.</p></div>';
            return;
        }
        const comparison = [
            { label: `Population (${left.populationYear || right.populationYear || "latest available"})`, left: left.population ? formattedNumber(left.population) : "Not listed", right: right.population ? formattedNumber(right.population) : "Not listed", leftNum: left.population, rightNum: right.population },
            { label: "Area", left: left.area ? `${formattedNumber(left.area)} km²` : "Not listed", right: right.area ? `${formattedNumber(right.area)} km²` : "Not listed", leftNum: left.area, rightNum: right.area },
            { label: "Capital", left: listValues(left.capital).join(", ") || "Not listed", right: listValues(right.capital).join(", ") || "Not listed" },
            { label: "Currency", left: currencyNames(left).join(", ") || "Not listed", right: currencyNames(right).join(", ") || "Not listed" },
            { label: "Languages", left: listValues(left.languages).join(", ") || "Not listed", right: listValues(right.languages).join(", ") || "Not listed" },
            { label: "Continent", left: listValues(left.continents).join(", ") || "Not listed", right: listValues(right.continents).join(", ") || "Not listed" },
            { label: "Neighbors", left: listValues(left.borders).map(code => state.countries.find(item => item.cca3 === code)?.name?.common || code).join(", ") || "None listed", right: listValues(right.borders).map(code => state.countries.find(item => item.cca3 === code)?.name?.common || code).join(", ") || "None listed" }
        ];
        $("#battleResults").innerHTML = `<div class="battle-table"><div class="battle-table-head"><div class="battle-country-head"><img src="${escapeHtml(left.flags?.png || "")}" alt="${escapeHtml(countryName(left))} flag"><span><strong>${escapeHtml(countryName(left))}</strong><small>${escapeHtml(listValues(left.continents).join(", "))}</small></span></div><span></span><div class="battle-country-head right"><span><strong>${escapeHtml(countryName(right))}</strong><small>${escapeHtml(listValues(right.continents).join(", "))}</small></span><img src="${escapeHtml(right.flags?.png || "")}" alt="${escapeHtml(countryName(right))} flag"></div></div>${comparison.map(item => {
            const leftWins = typeof item.leftNum === "number" && typeof item.rightNum === "number" && item.leftNum > item.rightNum;
            const rightWins = typeof item.leftNum === "number" && typeof item.rightNum === "number" && item.rightNum > item.leftNum;
            return `<div class="battle-row"><strong class="${leftWins ? "battle-winner" : ""}">${escapeHtml(item.left)}</strong><span>${escapeHtml(item.label)}</span><strong class="${rightWins ? "battle-winner" : ""}">${escapeHtml(item.right)}</strong></div>`;
        }).join("")}</div>`;
    }

    function surpriseMe() {
        if (!state.countries.length) return;
        let country = state.countries[Math.floor(Math.random() * state.countries.length)];
        if (state.countries.length > 1 && country === state.currentFact) country = state.countries[(state.countries.indexOf(country) + 1) % state.countries.length];
        const result = $("#surpriseResult");
        const fact = makeFact(country);
        result.classList.remove("is-active");
        result.innerHTML = `<div class="surprise-art"><img src="${imageUrl(country, 1200)}" alt="Travel landscape inspiration for ${escapeHtml(countryName(country))}"><div class="surprise-stamp">✳<span>GO<br>ANYWHERE</span></div><div class="surprise-card-content"><span>${countryFlag(country)} &nbsp; ${escapeHtml(listValues(country.continents).join(", ").toUpperCase())}</span><h3>${escapeHtml(countryName(country))}</h3><p>${fact.title}</p><a href="#country/${encodeURIComponent(country.cca3)}">Explore ${escapeHtml(countryName(country))} <span>↗</span></a></div></div>`;
        requestAnimationFrame(() => result.classList.add("is-active"));
    }

    function openCountryByName(name) {
        const normalized = name.toLocaleLowerCase();
        const country = state.countries.find(item => countryName(item).toLocaleLowerCase() === normalized);
        if (country) location.hash = `country/${encodeURIComponent(country.cca3)}`;
        else {
            $("#countrySearch").value = name;
            filterCountries();
            location.hash = "countries";
            showToast(`No country named “${name}” was found.`);
        }
    }

    function updateRoute() {
        const route = decodeURIComponent(location.hash.slice(1));
        const match = route.match(/^country\/([a-z0-9-]+)$/i);
        if (!match) {
            exitCountryDetail();
            const section = route === "map" ? "mapSection" : route;
            const target = document.getElementById(section);
            if (target) $$(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.nav === (section === "mapSection" ? "map" : section)));
            if (route === "home" || !route) $$(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.nav === "home"));
            return;
        }
        const country = state.countries.find(item => item.cca3.toLowerCase() === match[1].toLowerCase());
        if (country) renderCountryDetail(country);
        else if (state.countries.length) {
            showToast("That country could not be found in the country directory.");
            location.hash = "countries";
        }
        $$(".nav-link").forEach(link => link.classList.remove("active"));
    }

    async function loadCountries() {
        try {
            const response = await fetch(COUNTRY_DATA_URL, { headers: { Accept: "application/json" } });
            if (!response.ok) throw new Error(`REST Countries returned HTTP ${response.status}`);
            const countries = await response.json();
            if (!Array.isArray(countries) || countries.length === 0) throw new Error("REST Countries returned an empty country list.");
            state.countries = countries.filter(country => country?.cca3 && country?.name?.common).map(normalizeCountry).sort((a, b) => countryName(a).localeCompare(countryName(b)));
            if (!state.countries.length) throw new Error("The country response did not contain usable country records.");
            try {
                await fetchPopulationData();
            } catch (error) {
                console.error("Could not load World Bank population data; the country directory remains available.", error);
            }
            state.filtered = [...state.countries];
            $("#countryStat").textContent = String(state.countries.length);
            renderCountryOptions();
            renderPopular();
            renderCountryGrid();
            renderFavorites();
            chooseDailyFact();
            initializeMap();
            updateRoute();
        } catch (error) {
            console.error("Could not load countries from REST Countries.", error);
            $("#countryGrid").innerHTML = '<div class="empty-results">We could not load the country directory. Check your connection and refresh to try again.</div>';
            $("#popularGrid").innerHTML = '<div class="empty-results">Featured country cards are temporarily unavailable.</div>';
            $("#resultsCount").textContent = "Country data unavailable";
            $("#dailyFactContent").textContent = "Country facts are temporarily unavailable.";
            $("#mapLoading").textContent = "Country coordinates are temporarily unavailable.";
            showToast("Country data could not be loaded. Please check your connection and refresh.");
        }
    }

    function bindEvents() {
        $("#themeToggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
        $("#countrySearch").addEventListener("input", filterCountries);
        $("#continentFilter").addEventListener("change", filterCountries);
        $("#sortCountries").addEventListener("change", filterCountries);
        $("#clearFilters").addEventListener("click", () => {
            $("#countrySearch").value = "";
            $("#continentFilter").value = "";
            $("#sortCountries").value = "az";
            filterCountries();
        });
        $("#loadMoreButton").addEventListener("click", () => {
            state.visibleCount += PAGE_SIZE;
            renderCountryGrid();
        });
        $("#heroSearchForm").addEventListener("submit", event => {
            event.preventDefault();
            const query = $("#heroSearch").value.trim();
            if (!query) {
                $("#heroSearch").focus();
                return;
            }
            $("#countrySearch").value = query;
            filterCountries();
            location.hash = "countries";
        });
        $("#newFactButton").addEventListener("click", () => {
            if (!state.countries.length) return;
            const currentIndex = state.countries.indexOf(state.currentFact);
            const offset = 1 + Math.floor(Math.random() * Math.max(1, state.countries.length - 1));
            displayFact(state.countries[(currentIndex + offset) % state.countries.length]);
        });
        $("#surpriseButton").addEventListener("click", surpriseMe);
        $("#battleCountryOne").addEventListener("change", renderBattle);
        $("#battleCountryTwo").addEventListener("change", renderBattle);
        $("#menuToggle").addEventListener("click", event => {
            const button = event.currentTarget;
            const expanded = button.getAttribute("aria-expanded") === "true";
            button.setAttribute("aria-expanded", String(!expanded));
            button.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
            $("#mainNav").classList.toggle("is-open", !expanded);
        });
        $("#mainNav").addEventListener("click", event => {
            if (event.target.closest("a")) {
                $("#mainNav").classList.remove("is-open");
                $("#menuToggle").setAttribute("aria-expanded", "false");
                $("#menuToggle").setAttribute("aria-label", "Open navigation");
            }
        });
        document.addEventListener("click", event => {
            const favoriteButton = event.target.closest("[data-favorite]");
            if (favoriteButton) {
                event.preventDefault();
                const code = favoriteButton.dataset.favorite;
                if (state.favorites.has(code)) state.favorites.delete(code);
                else state.favorites.add(code);
                saveFavorites();
                $(`[data-favorite="${CSS.escape(code)}"]`)?.classList.toggle("is-favorite", state.favorites.has(code));
                $$(`[data-favorite="${CSS.escape(code)}"]`).forEach(button => {
                    const country = state.countries.find(item => item.cca3 === code);
                    const saved = state.favorites.has(code);
                    button.textContent = saved ? "♥" : "♡";
                    button.setAttribute("aria-pressed", String(saved));
                    button.setAttribute("aria-label", `${saved ? "Remove" : "Add"} ${country ? countryName(country) : "country"} ${saved ? "from" : "to"} favorites`);
                });
                return;
            }
            const openTarget = event.target.closest("[data-open-country]");
            if (openTarget) location.hash = `country/${encodeURIComponent(openTarget.dataset.openCountry)}`;
            const featured = event.target.closest("[data-country-name]");
            if (featured) openCountryByName(featured.dataset.countryName);
        });
        document.addEventListener("keydown", event => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                $("#countrySearch").focus();
                location.hash = "countries";
            }
            const openTarget = event.target.closest("[data-open-country]");
            if (openTarget && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                location.hash = `country/${encodeURIComponent(openTarget.dataset.openCountry)}`;
            }
        });
        window.addEventListener("hashchange", updateRoute);
        window.addEventListener("scroll", () => $("#backTop").classList.toggle("is-visible", window.scrollY > 600), { passive: true });
        $("#backTop").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
        $("#currentYear").textContent = String(new Date().getFullYear());
    }

    loadPreferences();
    bindEvents();
    loadCountries();
})();