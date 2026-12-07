/* FareWise frontend for the local Python API. */
(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const apiHost = location.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
  const apiUrl = `http://${apiHost}:5001/api`;
  const farePrice = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  let routeListRequest = 0;
  let signedIn = false;

  function showView() {
    const hash = location.hash.slice(1);
    const views = ['explore', 'historical', 'routes'];
    const view = views.includes(hash) ? hash : 'explore';
    for (const name of views) $('#view-' + name).hidden = name !== view;
    $$('.tab').forEach(tab => {
      const active = tab.dataset.view === view;
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    if (view === 'routes') loadSavedRoutes();
  }

  function renderSavedRoute(route) {
    const card = document.createElement('article');
    card.className = 'pass';
    card.innerHTML = '<div class="pass-main"><h2 class="pass-code"></h2><p class="pass-airline"></p><p class="pass-note"></p>'
      + '<p class="pass-note recommendation"></p>'
      + '<div class="pass-actions"><button type="button" class="edit-route" aria-haspopup="dialog" aria-controls="routeDialog">Edit</button>'
      + '<button type="button" class="danger">Delete</button></div></div>'
      + '<div class="pass-stub"><span class="stub-label">Target price</span><span class="stub-price"></span></div>';
    const routeLabel = `${route.origin_airport} → ${route.destination_airport}`;
    card.querySelector('h2').textContent = routeLabel;
    card.querySelector('.pass-airline').textContent = route.airline_name || 'Any airline';
    const note = card.querySelector('.pass-note');
    note.textContent = route.note || '';
    note.hidden = !route.note;
    const recommendation = card.querySelector('.recommendation');
    recommendation.textContent = 'No booking recommendation available.';
    if (route.recommended_avg_fare != null) {
      const days = route.min_days === route.max_days ? route.min_days : `${route.min_days}–${route.max_days}`;
      recommendation.textContent = `Historically cheapest: ${days} days ahead, averaging ${farePrice.format(route.recommended_avg_fare)} across ${route.observation_count} fares.`;
      if (route.cheapest_airline) {
        recommendation.textContent += ` Lowest-average airline on this route: ${route.cheapest_airline}.`;
      }
    }
    card.querySelector('.stub-price').textContent =
      route.target_price == null ? '—' : farePrice.format(route.target_price);
    const editButton = card.querySelector('.edit-route');
    editButton.setAttribute('aria-label', `Edit saved route ${routeLabel}`);
    editButton.addEventListener('click', () => openRouteDialog(route));
    const deleteButton = card.querySelector('.danger');
    deleteButton.setAttribute('aria-label', `Delete saved route ${routeLabel}`);
    deleteButton.addEventListener('click', () => deleteSavedRoute(route.route_id, routeLabel, deleteButton));
    return card;
  }

  async function deleteSavedRoute(routeId, routeLabel, button) {
    if (button.disabled || !window.confirm(`Permanently delete saved route ${routeLabel}?`)) return;

    button.disabled = true;
    const status = $('#routesStatus');
    try {
      const response = await fetch(`${apiUrl}/saved-routes/${routeId}`, {
        method: 'DELETE',
        credentials: 'include',
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 401) {
        setSignedInUser(null);
        await loadSavedRoutes();
        return;
      }
      if (response.status === 204 || response.status === 404) {
        await loadSavedRoutes();
        return;
      }
      const result = await response.json().catch(() => null);
      status.textContent = result?.error || 'Could not delete the saved route.';
      status.hidden = false;
    } catch {
      status.textContent = 'Could not confirm deletion. Reopen My Routes to check.';
      status.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  async function loadSavedRoutes() {
    const request = ++routeListRequest;
    const passes = $('#passes');
    const status = $('#routesStatus');
    passes.replaceChildren();
    status.hidden = false;
    if (!signedIn) {
      $('#routeCount').textContent = '0';
      status.textContent = 'Sign in to see your saved routes.';
      return;
    }
    status.textContent = 'Loading saved routes…';
    try {
      const response = await fetch(`${apiUrl}/saved-routes`, {
        credentials: 'include',
        signal: AbortSignal.timeout(30000),
      });
      if (request !== routeListRequest) return;
      if (response.status === 401) setSignedInUser(null);
      const routes = await response.json().catch(() => null);
      if (request !== routeListRequest) return;
      if (!response.ok || !Array.isArray(routes)) {
        throw new Error(routes?.error || 'Could not load saved routes.');
      }
      $('#routeCount').textContent = routes.length;
      passes.replaceChildren(...routes.map(renderSavedRoute));
      status.textContent = 'No saved routes yet.';
      status.hidden = routes.length > 0;
    } catch (error) {
      if (request !== routeListRequest) return;
      $('#routeCount').textContent = '0';
      status.textContent = error instanceof TypeError ? 'Could not reach the saved-routes endpoint.' : error.message;
    }
  }

  function updateBoard() {
    for (const [input, board] of [['#originInput', '#flapOrigin'], ['#destInput', '#flapDest']]) {
      const text = ($(input).value.trim() || '---').toUpperCase().slice(0, 4);
      $(board).replaceChildren(...[...text].map(letter => {
        const cell = document.createElement('span');
        cell.textContent = letter;
        return cell;
      }));
    }
  }

  function updateClock() {
    $('#clock').textContent = 'LOCAL ' + new Date().toLocaleTimeString('en-US', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
  }

  $('#statusText').textContent = 'Flight search ready · Enter origin and destination';
  $('#popularChips').textContent = 'No routes loaded.';
  $('#delayed').hidden = true;

  async function loadAirlines() {
    const status = $('#airlineStatus');
    try {
      const response = await fetch(`${apiUrl}/airlines`, {
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error('Airline lookup failed.');
      const airlines = await response.json();
      for (const airline of airlines) {
        $('#airlineSelect').add(new Option(airline.airline_name, airline.airline_id));
        $('#airlineSelectB').add(new Option(airline.airline_name, airline.airline_id));
        $('#fAirline').add(new Option(airline.airline_name, airline.airline_id));
      }
    } catch {
      status.textContent = 'Airline options unavailable.';
    }
  }

  async function searchFlights(event) {
    event.preventDefault();
    const origin = $('#originInput').value.trim().toUpperCase();
    const destination = $('#destInput').value.trim().toUpperCase();
    const status = $('#flightStatus');
    const comparison = $('#compareFlightResults');
    const chartPanel = $('#historicalChartPanel');
    const leaderboard = $('#airlineLeaderboard');
    const dealsPanel = $('#historicalDealsPanel');
    const historicalLink = $('#viewHistoricalFares');
    const historicalEmpty = $('#historicalEmpty');
    comparison.hidden = true;
    chartPanel.hidden = true;
    leaderboard.hidden = true;
    dealsPanel.hidden = true;
    historicalLink.hidden = true;
    historicalEmpty.hidden = false;
    $('#flightRows').replaceChildren();
    $('#flightTableWrap').hidden = true;
    if (![origin, destination].every(code => /^[A-Z0-9]{2,10}$/.test(code))) {
      status.textContent = 'Enter airport codes such as EWR and LAX.';
      return;
    }
    $('#chartSub').textContent = `${origin} → ${destination} · Days before departure`;
    chartPanel.hidden = false;
    leaderboard.hidden = false;
    $('#historicalDealsRoute').textContent = `${origin} → ${destination}`;
    dealsPanel.hidden = false;
    historicalLink.hidden = false;
    historicalEmpty.hidden = true;
    const button = $('#searchFlightsBtn');
    button.disabled = true;
    const compare = !$('#compareControls').hidden;
    comparison.hidden = !compare;
    try {
      await Promise.all([
        loadFlights(origin, destination, $('#airlineSelect'), $('#controls [data-key="stops"] .on').dataset.value,
          status, $('#flightTableWrap'), $('#flightRows')),
        compare && loadFlights(origin, destination, $('#airlineSelectB'),
          $('#compareControls [data-key="stops"] .on').dataset.value,
          $('#compareFlightStatus'), $('#compareFlightTableWrap'), $('#compareFlightRows')),
        loadAirlineLeaderboard(origin, destination),
        loadHistoricalDeals(origin, destination),
        loadBookingChart(origin, destination,
          compare ? [$('#airlineSelect'), $('#airlineSelectB')] : [$('#airlineSelect')]),
      ]);
    } finally {
      button.disabled = false;
    }
  }

  async function loadBookingChart(origin, destination, airlineSelects) {
    const status = $('#chartStatus');
    const scroll = $('#chartScroll');
    const legend = $('#legend');
    scroll.hidden = true;
    legend.hidden = true;
    status.textContent = 'Loading booking-window averages…';

    try {
      const series = await Promise.all(airlineSelects.map(async (select, index) => {
        const name = select.selectedOptions[0].textContent;
        const label = airlineSelects.length === 1 ? name : `${index === 0 ? 'A' : 'B'} · ${name}`;
        const params = new URLSearchParams({ origin, destination });
        if (select.value) params.set('airline_id', select.value);
        const response = await fetch(`${apiUrl}/booking-windows?${params}`, {
          signal: AbortSignal.timeout(30000),
        });
        const windows = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(windows)) {
          throw new Error(windows?.error || 'Could not load booking-window averages.');
        }
        return { label, windows };
      }));

      if (series.every(item => item.windows.length === 0)) {
        status.textContent = 'No booking windows have at least five fare observations for these selections.';
        return;
      }
      renderBookingChart(series);
      const missing = series.find(item => item.windows.length === 0);
      status.textContent = missing ? `${missing.label} has no booking window with at least five observations.` : '';
      scroll.hidden = false;
      legend.hidden = false;
    } catch (error) {
      status.textContent = error instanceof TypeError
        ? 'Cannot reach the booking-window API. Check that Flask is running.'
        : error.message;
    }
  }

  function renderBookingChart(series) {
    const chart = $('#chart');
    const legend = $('#legend');
    const axis = $('#chartYAxis');
    const grid = $('#chartGrid');
    const bars = $('#chartBars');
    const labels = $('#chartLabels');
    for (const element of [legend, axis, grid, bars, labels]) element.replaceChildren();

    const allWindows = series.flatMap(item => item.windows);
    const windows = [...new Map(allWindows.map(window => [window.window_id, window])).values()]
      .sort((a, b) => b.min_days - a.min_days || a.window_id - b.window_id);
    const lowest = series.map(item => Math.min(...item.windows.map(window => Number(window.avg_fare))));
    const maxFare = Math.max(...allWindows.map(window => Number(window.avg_fare)));
    const tick = Math.max(1, Math.ceil(maxFare / 4));
    const descriptions = [];
    chart.style.minWidth = `${54 + windows.length * (series.length === 2 ? 160 : 100)}px`;

    const legendItems = [...series.map((item, index) => [index === 0 ? 'la' : 'lb', item.label]),
      ['lbest', 'Lowest average']];
    for (const [colorClass, text] of legendItems) {
      const item = document.createElement('span');
      const swatch = document.createElement('i');
      swatch.className = colorClass;
      item.append(swatch, text);
      legend.appendChild(item);
    }

    for (let index = 0; index <= 4; index++) {
      const label = document.createElement('span');
      const line = document.createElement('div');
      label.textContent = `$${index * tick}`;
      line.className = 'grid-line';
      label.style.bottom = line.style.bottom = `${index * 25}%`;
      axis.appendChild(label);
      grid.appendChild(line);
    }

    for (const window of windows) {
      const days = `${window.min_days}–${window.max_days} days`;
      const column = document.createElement('div');
      const label = document.createElement('div');
      const name = document.createElement('b');
      const range = document.createElement('small');
      column.className = 'col';
      label.className = 'x-label';
      name.textContent = window.booking_window;
      range.textContent = days;
      label.append(name, range);
      labels.appendChild(label);

      series.forEach((item, index) => {
        const entry = item.windows.find(candidate => candidate.window_id === window.window_id);
        const bar = document.createElement('div');
        bar.className = index === 0 ? 'bar' : 'bar b';
        column.appendChild(bar);
        if (!entry) {
          bar.classList.add('unavailable');
          return;
        }
        const average = Number(entry.avg_fare);
        const isLowest = average === lowest[index];
        const value = document.createElement('span');
        value.className = 'val';
        value.textContent = farePrice.format(average);
        bar.style.height = `${100 * average / (tick * 4)}%`;
        bar.classList.toggle('lowest', isLowest);
        bar.title = `${item.label}, ${window.booking_window} (${days}): ${value.textContent}, ${entry.total_fares} observations${isLowest ? ', lowest average' : ''}.`;
        descriptions.push(bar.title);
        bar.appendChild(value);
      });
      bars.appendChild(column);
    }
    chart.setAttribute('aria-label', `Average historical fares by booking window. ${descriptions.join(' ')}`);
  }

  async function loadHistoricalDeals(origin, destination) {
    const status = $('#historicalDealsStatus');
    const table = $('#historicalDealsTableWrap');
    const rows = $('#historicalDealsRows');
    table.hidden = true;
    rows.replaceChildren();
    status.textContent = 'Loading historical deals…';
    status.hidden = false;
    try {
      const params = new URLSearchParams({ origin, destination });
      const response = await fetch(`${apiUrl}/historical-deals?${params}`, {
        signal: AbortSignal.timeout(30000),
      });
      const deals = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(deals)) {
        throw new Error(deals?.error || 'Could not load historical deals.');
      }
      for (const deal of deals) {
        const row = document.createElement('tr');
        const date = deal.departure_date ? new Date(deal.departure_date) : null;
        const savings = Number(deal.savings);
        let difference = '—';
        if (deal.savings != null && Number.isFinite(savings)) {
          difference = savings === 0 ? 'Same as average'
            : `${farePrice.format(Math.abs(savings))} ${savings > 0 ? 'below' : 'above'}`;
        }
        const values = [
          deal.airline_name,
          date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('en-US', { timeZone: 'UTC' }) : '—',
          deal.fare == null ? '—' : farePrice.format(deal.fare),
          deal.avg_price == null ? '—' : farePrice.format(deal.avg_price),
          difference,
        ];
        row.replaceChildren(...values.map(value => {
          const cell = document.createElement('td');
          cell.textContent = value ?? '—';
          return cell;
        }));
        rows.appendChild(row);
      }
      table.hidden = deals.length === 0;
      status.hidden = deals.length > 0;
      status.textContent = deals.length ? '' : 'No historical deals match this route.';
    } catch (error) {
      status.textContent = error instanceof TypeError
        ? 'Cannot reach the historical-deals API. Check that Flask is running.'
        : error.message;
    }
  }

  async function loadAirlineLeaderboard(origin, destination) {
    const status = $('#leaderboardRoute');
    const table = $('#leaderboardTableWrap');
    const rows = $('#leaderboard');
    const route = `${origin} → ${destination}`;
    table.hidden = true;
    rows.replaceChildren();
    status.textContent = `${route} · Loading airline averages…`;
    try {
      const params = new URLSearchParams({ origin, destination });
      const response = await fetch(`${apiUrl}/airline-leaderboard?${params}`, {
        signal: AbortSignal.timeout(30000),
      });
      const airlines = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(airlines)) {
        throw new Error(airlines?.error || 'Could not load the airline leaderboard.');
      }
      for (const airline of airlines) {
        const row = document.createElement('tr');
        const values = [
          airline.airline_name,
          airline.avg_price == null ? '—' : farePrice.format(airline.avg_price),
          airline.min_price == null ? '—' : farePrice.format(airline.min_price),
          airline.total_flights,
        ];
        row.replaceChildren(...values.map(value => {
          const cell = document.createElement('td');
          cell.textContent = value ?? '—';
          return cell;
        }));
        rows.appendChild(row);
      }
      table.hidden = airlines.length === 0;
      status.textContent = airlines.length
        ? `${route} · Ranked by average historical fare`
        : `${route} · No airlines have at least five fare observations.`;
    } catch (error) {
      status.textContent = error instanceof TypeError
        ? 'Cannot reach the leaderboard API. Check that Flask is running.'
        : error.message;
    }
  }

  async function loadFlights(origin, destination, airline, stops, status, tableWrap, rows) {
    tableWrap.hidden = true;
    rows.replaceChildren();
    const airlineName = airline.selectedOptions[0].textContent;
    status.textContent = `Searching ${origin} → ${destination}…`;
    try {
      const params = new URLSearchParams({ origin, destination });
      const airlineId = airline.value;
      if (airlineId) params.set('airline_id', airlineId);
      if (stops !== 'any') params.set('stops', stops);
      const response = await fetch(`${apiUrl}/flights?${params}`, {
        signal: AbortSignal.timeout(30000),
      });
      const flights = await response.json();
      if (!response.ok) throw new Error(flights.error || `Search failed (${response.status}).`);
      if (!Array.isArray(flights)) throw new Error('The API returned an unexpected response.');
      for (const flight of flights) {
        const row = document.createElement('tr');
        const date = flight.departure_date ? new Date(flight.departure_date) : null;
        const values = [
          flight.origin_airport, flight.destination_airport, flight.airline_name,
          date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('en-US', { timeZone: 'UTC' }) : '—',
          flight.fare == null ? '—' : Number(flight.fare).toLocaleString('en-US', { style: 'currency', currency: 'USD' }),
          flight.num_stops ?? '—',
          flight.duration_min == null ? '—' : `${flight.duration_min} min`,
        ];
        row.replaceChildren(...values.map(value => {
          const cell = document.createElement('td');
          cell.textContent = value ?? '—';
          return cell;
        }));
        rows.appendChild(row);
      }
      tableWrap.hidden = flights.length === 0;
      status.textContent = flights.length
        ? `${origin} → ${destination} · ${airlineName}: ${flights.length} fare records, cheapest first (maximum 20).`
        : `No fare records found for ${origin} → ${destination} · ${airlineName}.`;
      if (airline.id === 'airlineSelect') $('#statusText').textContent = 'Connected to Python API · Cloud SQL search complete';
    } catch (error) {
      status.textContent = error.name === 'TimeoutError'
        ? 'Search timed out. Check Flask and the Cloud SQL proxy.'
        : error instanceof TypeError
          ? 'Cannot reach the API. Start Flask on port 5001 and check the Cloud SQL proxy.'
          : error.message;
      if (airline.id === 'airlineSelect') $('#statusText').textContent = 'Search failed · Check the Python backend';
    }
  }

  $$('form').forEach(form => form.addEventListener('submit', event => event.preventDefault()));
  const signInDialog = $('#signInDialog');
  const signUpDialog = $('#signUpDialog');
  const signUpForm = $('#signUpForm');
  const submitSignUp = $('#submitSignUp');
  const backToSignIn = $('#backToSignIn');
  const signUpError = $('#signUpError');
  const signInStatus = $('#signInStatus');
  const signInForm = $('#signInForm');
  const signInButton = $('#signInButton');
  const signOutButton = $('#signOutButton');
  const saveRouteButton = $('#saveRouteBtn');
  const submitSignIn = $('#submitSignIn');
  const cancelSignIn = $('#cancelSignIn');
  const showSignUp = $('#showSignUp');
  const signInError = $('#signInError');
  function setSignedInUser(user) {
    signedIn = Boolean(user);
    const label = user?.username || (signedIn ? 'Account' : 'Sign in');
    signInButton.querySelector('.user-name').textContent = label;
    signInButton.setAttribute('aria-label', signedIn ? `Signed in as ${label}. Switch account` : 'Sign in');
    signOutButton.hidden = !signedIn;
  }

  async function restoreSession() {
    signInButton.disabled = true;
    saveRouteButton.disabled = true;
    try {
      const response = await fetch(`${apiUrl}/session`, {
        credentials: 'include',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error();
      const { user } = await response.json();
      setSignedInUser(user);
    } catch {
      $('#statusText').textContent = 'Could not check sign-in status. Sign in to access saved routes.';
    } finally {
      signInButton.disabled = false;
      saveRouteButton.disabled = false;
      loadSavedRoutes();
    }
  }

  signInButton.addEventListener('click', () => signInDialog.showModal());
  signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    signInButton.disabled = true;
    saveRouteButton.disabled = true;
    try {
      const response = await fetch(`${apiUrl}/session`, {
        method: 'DELETE',
        credentials: 'include',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error();
      setSignedInUser(null);
      loadSavedRoutes();
      $('#statusText').textContent = 'Signed out.';
    } catch {
      $('#statusText').textContent = 'Could not sign out. Please try again.';
    } finally {
      signOutButton.disabled = false;
      signInButton.disabled = false;
      saveRouteButton.disabled = false;
      if (!signedIn) signInButton.focus();
    }
  });
  cancelSignIn.addEventListener('click', () => signInDialog.close());
  signInDialog.addEventListener('close', () => {
    signInForm.reset();
    signInStatus.hidden = true;
    signInError.hidden = true;
  });
  signInDialog.addEventListener('cancel', event => {
    if (submitSignIn.disabled) event.preventDefault();
  });
  signInForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitSignIn.disabled) return;

    const payload = Object.fromEntries(new FormData(signInForm));
    signInStatus.hidden = true;
    signInError.hidden = true;
    submitSignIn.disabled = true;
    cancelSignIn.disabled = true;
    showSignUp.disabled = true;
    submitSignIn.textContent = 'Signing in…';
    try {
      const response = await fetch(`${apiUrl}/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !Number.isInteger(result?.user_id)) {
        signInError.textContent = result?.error || `Could not sign in (${response.status}).`;
        signInError.hidden = false;
        return;
      }
      setSignedInUser(result);
      signInDialog.close();
      loadSavedRoutes();
    } catch {
      signInError.textContent = 'Could not reach the sign-in endpoint. Check that the API is running.';
      signInError.hidden = false;
    } finally {
      submitSignIn.disabled = false;
      cancelSignIn.disabled = false;
      showSignUp.disabled = false;
      submitSignIn.textContent = 'Sign in';
    }
  });
  showSignUp.addEventListener('click', () => {
    signInDialog.close();
    signUpDialog.showModal();
  });
  backToSignIn.addEventListener('click', () => {
    signUpDialog.close();
    signInDialog.showModal();
  });
  signUpDialog.addEventListener('close', () => {
    signUpForm.reset();
    signUpError.hidden = true;
  });
  signUpDialog.addEventListener('cancel', event => {
    if (submitSignUp.disabled) event.preventDefault();
  });
  signUpForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitSignUp.disabled) return;

    const payload = Object.fromEntries(new FormData(signUpForm));
    signUpError.hidden = true;
    submitSignUp.disabled = true;
    backToSignIn.disabled = true;
    submitSignUp.textContent = 'Creating account…';
    try {
      const response = await fetch(`${apiUrl}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 201) {
        signUpDialog.close();
        $('#signInEmail').value = payload.email.trim();
        signInStatus.textContent = 'Account created.';
        signInStatus.hidden = false;
        signInDialog.showModal();
      } else {
        const result = await response.json().catch(() => null);
        signUpError.textContent = result?.error || `Could not create account (${response.status}).`;
        signUpError.hidden = false;
      }
    } catch {
      signUpError.textContent = 'Could not confirm account creation. Check that the API is running.';
      signUpError.hidden = false;
    } finally {
      submitSignUp.disabled = false;
      backToSignIn.disabled = false;
      submitSignUp.textContent = 'Create account';
    }
  });
  const routeDialog = $('#routeDialog');
  const routeForm = $('#routeForm');
  const routeSubmit = $('#dialogSubmit');
  const routeCancel = $('#dialogCancel');
  const routeError = $('#formError');
  const routeOrigin = $('#fOrigin');
  const routeDestination = $('#fDest');
  const routeAirline = $('#fAirline');
  let editingRouteId = null;

  function updateRouteTitle() {
    $('#dlgOrigin').textContent = routeOrigin.value.trim().toUpperCase() || '---';
    $('#dlgDest').textContent = routeDestination.value.trim().toUpperCase() || '---';
  }

  function openRouteDialog(route = null) {
    if (!signedIn) {
      signInDialog.showModal();
      return;
    }
    routeForm.reset();
    routeError.textContent = '';
    editingRouteId = route?.route_id ?? null;
    const editing = editingRouteId !== null;
    $('#dialogMode').textContent = editing ? 'Edit route' : 'New route';
    routeSubmit.textContent = editing ? 'Save changes' : 'Save route';
    routeOrigin.value = route?.origin_airport ?? $('#originInput').value.trim().toUpperCase();
    routeDestination.value = route?.destination_airport ?? $('#destInput').value.trim().toUpperCase();
    routeOrigin.readOnly = routeDestination.readOnly = editing;
    routeAirline.closest('.field').hidden = editing;
    routeAirline.value = $('#airlineSelect').value;
    $('#fTarget').value = route?.target_price ?? '';
    $('#fNote').value = route?.note ?? '';
    updateRouteTitle();
    routeDialog.showModal();
  }

  saveRouteButton.addEventListener('click', () => openRouteDialog());
  routeOrigin.addEventListener('input', updateRouteTitle);
  routeDestination.addEventListener('input', updateRouteTitle);
  routeCancel.addEventListener('click', () => routeDialog.close());
  routeDialog.addEventListener('cancel', event => {
    if (routeSubmit.disabled) event.preventDefault();
  });
  routeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (routeSubmit.disabled) return;

    const editing = editingRouteId !== null;
    const url = editing ? `${apiUrl}/saved-routes/${editingRouteId}` : `${apiUrl}/saved-routes`;
    const origin = routeOrigin.value.trim().toUpperCase();
    const destination = routeDestination.value.trim().toUpperCase();
    const payload = {
      target_price: $('#fTarget').value,
      note: $('#fNote').value.trim(),
    };
    if (!editing) {
      payload.origin_airport = origin;
      payload.destination_airport = destination;
      payload.airline_id = routeAirline.value ? Number(routeAirline.value) : null;
    }
    routeError.textContent = '';
    routeSubmit.disabled = true;
    routeCancel.disabled = true;
    routeSubmit.textContent = 'Saving…';
    try {
      const response = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === (editing ? 204 : 201)) {
        routeDialog.close();
        $('#statusText').textContent = `${editing ? 'Updated' : 'Saved'} route ${origin} → ${destination}.`;
        loadSavedRoutes();
      } else {
        if (response.status === 401) {
          setSignedInUser(null);
          loadSavedRoutes();
        }
        const result = await response.json().catch(() => null);
        routeError.textContent = result?.error || `Could not save route (${response.status}).`;
      }
    } catch {
      routeError.textContent = 'Could not confirm the route was saved. Check that the API is running.';
    } finally {
      routeSubmit.disabled = false;
      routeCancel.disabled = false;
      routeSubmit.textContent = editing ? 'Save changes' : 'Save route';
    }
  });
  function setupAirportSearch(input, list) {
    let timer;
    let request;
    let active = -1;

    function close() {
      clearTimeout(timer);
      request?.abort();
      list.replaceChildren();
      list.hidden = true;
      active = -1;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }

    function choose(option) {
      input.value = option.dataset.code;
      close();
      updateBoard();
    }

    input.addEventListener('input', () => {
      close();
      updateBoard();
      const keyword = input.value.trim();
      if (!keyword) return;

      timer = setTimeout(async () => {
        const controller = new AbortController();
        request = controller;
        try {
          const params = new URLSearchParams({ q: keyword });
          const response = await fetch(`${apiUrl}/airports?${params}`, { signal: controller.signal });
          if (!response.ok) return;
          const airports = await response.json();
          if (controller.signal.aborted || document.activeElement !== input) return;

          for (const airport of airports) {
            const option = document.createElement('li');
            option.id = `${list.id}-${list.children.length}`;
            option.dataset.code = airport.airport_code;
            option.setAttribute('role', 'option');
            option.setAttribute('aria-selected', 'false');
            const code = document.createElement('span');
            code.className = 'code';
            code.textContent = airport.airport_code;
            const name = document.createElement('span');
            name.className = 'place';
            name.textContent = [airport.airport_name, airport.city].filter(Boolean).join(' · ');
            option.append(code, name);
            list.appendChild(option);
          }
          list.hidden = list.children.length === 0;
          input.setAttribute('aria-expanded', String(!list.hidden));
        } catch {
          // Airport codes can still be entered directly if suggestions are unavailable.
        }
      }, 200);
    });
    input.addEventListener('blur', close);
    list.addEventListener('mousedown', event => event.preventDefault());
    list.addEventListener('click', event => {
      const option = event.target.closest('[role="option"]');
      if (option) choose(option);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        close();
      } else if (!list.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const options = [...list.children];
        const next = event.key === 'ArrowDown' ? active + 1 : (active < 0 ? options.length - 1 : active - 1);
        active = (next + options.length) % options.length;
        options.forEach((option, index) => {
          option.classList.toggle('active', index === active);
          option.setAttribute('aria-selected', String(index === active));
        });
        input.setAttribute('aria-activedescendant', options[active].id);
        options[active].scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && active >= 0) {
        event.preventDefault();
        choose(list.children[active]);
      }
    });
    return close;
  }

  const closeOriginSuggestions = setupAirportSearch($('#originInput'), $('#originSuggest'));
  const closeDestinationSuggestions = setupAirportSearch($('#destInput'), $('#destSuggest'));
  $('#controls').addEventListener('submit', event => {
    closeOriginSuggestions();
    closeDestinationSuggestions();
    searchFlights(event);
  });
  $('#swapBtn').addEventListener('click', () => {
    const origin = $('#originInput');
    const destination = $('#destInput');
    [origin.value, destination.value] = [destination.value, origin.value];
    closeOriginSuggestions();
    closeDestinationSuggestions();
    updateBoard();
  });
  $$('[data-key="stops"]').forEach(segment => segment.addEventListener('click', event => {
    const button = event.target.closest('button[data-value]');
    if (!button) return;
    [...segment.querySelectorAll('button')].forEach(item => {
      const selected = item === button;
      item.classList.toggle('on', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
  }));
  $('#compareToggle').addEventListener('click', event => {
    const button = event.currentTarget;
    const expanded = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(expanded));
    $('#compareControls').hidden = !expanded;
    if (!expanded) $('#compareFlightResults').hidden = true;
  });
  window.addEventListener('hashchange', showView);
  showView();
  restoreSession();
  updateBoard();
  updateClock();
  loadAirlines();
  setInterval(updateClock, 15000);
})();
