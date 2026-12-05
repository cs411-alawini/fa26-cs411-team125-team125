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
    const routes = location.hash === '#routes';
    $('#view-explore').hidden = routes;
    $('#view-routes').hidden = !routes;
    $$('.tab').forEach(tab => tab.classList.toggle('active',
      tab.dataset.view === (routes ? 'routes' : 'explore')));
    if (routes) loadSavedRoutes();
  }

  function renderSavedRoute(route) {
    const card = document.createElement('article');
    card.className = 'pass';
    card.innerHTML = '<div class="pass-main"><h2 class="pass-code"></h2><p class="pass-airline"></p><p class="pass-note"></p>'
      + '<div class="pass-actions"><button type="button" class="danger">Delete</button></div></div>'
      + '<div class="pass-stub"><span class="stub-label">Target price</span><span class="stub-price"></span></div>';
    const routeLabel = `${route.origin_airport} → ${route.destination_airport}`;
    card.querySelector('h2').textContent = routeLabel;
    card.querySelector('.pass-airline').textContent = route.airline_name || 'Any airline';
    const note = card.querySelector('.pass-note');
    note.textContent = route.note || '';
    note.hidden = !route.note;
    card.querySelector('.stub-price').textContent =
      route.target_price == null ? '—' : farePrice.format(route.target_price);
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
  $('#chart').textContent = 'Fare charts will appear here once the Python backend is connected.';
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
    const leaderboard = $('#airlineLeaderboard');
    comparison.hidden = true;
    leaderboard.hidden = true;
    $('#flightRows').replaceChildren();
    $('#flightTableWrap').hidden = true;
    if (![origin, destination].every(code => /^[A-Z0-9]{2,10}$/.test(code))) {
      status.textContent = 'Enter airport codes such as EWR and LAX.';
      return;
    }
    leaderboard.hidden = false;
    const button = $('#searchFlightsBtn');
    button.disabled = true;
    const compare = !$('#compareControls').hidden;
    comparison.hidden = !compare;
    try {
      await Promise.all([
        loadFlights(origin, destination, $('#airlineSelect'), status, $('#flightTableWrap'), $('#flightRows')),
        compare && loadFlights(origin, destination, $('#airlineSelectB'), $('#compareFlightStatus'),
          $('#compareFlightTableWrap'), $('#compareFlightRows')),
        loadAirlineLeaderboard(origin, destination),
      ]);
    } finally {
      button.disabled = false;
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

  async function loadFlights(origin, destination, airline, status, tableWrap, rows) {
    tableWrap.hidden = true;
    rows.replaceChildren();
    const airlineName = airline.selectedOptions[0].textContent;
    status.textContent = `Searching ${origin} → ${destination}…`;
    try {
      const params = new URLSearchParams({ origin, destination });
      const airlineId = airline.value;
      if (airlineId) params.set('airline_id', airlineId);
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

  $$('.seg[data-key] button').forEach(control => { control.disabled = true; });
  $('#results').hidden = true;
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
  function updateRouteTitle() {
    $('#dlgOrigin').textContent = routeOrigin.value.trim().toUpperCase() || '---';
    $('#dlgDest').textContent = routeDestination.value.trim().toUpperCase() || '---';
  }

  saveRouteButton.addEventListener('click', () => {
    if (!signedIn) {
      signInDialog.showModal();
      return;
    }
    routeForm.reset();
    routeError.textContent = '';
    routeOrigin.value = $('#originInput').value.trim().toUpperCase();
    routeDestination.value = $('#destInput').value.trim().toUpperCase();
    $('#fAirline').value = $('#airlineSelect').value;
    updateRouteTitle();
    routeDialog.showModal();
  });
  routeOrigin.addEventListener('input', updateRouteTitle);
  routeDestination.addEventListener('input', updateRouteTitle);
  routeCancel.addEventListener('click', () => routeDialog.close());
  routeDialog.addEventListener('cancel', event => {
    if (routeSubmit.disabled) event.preventDefault();
  });
  routeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (routeSubmit.disabled) return;

    const airlineId = $('#fAirline').value;
    const payload = {
      origin_airport: routeOrigin.value.trim().toUpperCase(),
      destination_airport: routeDestination.value.trim().toUpperCase(),
      airline_id: airlineId ? Number(airlineId) : null,
      target_price: $('#fTarget').value,
      note: $('#fNote').value.trim(),
    };
    routeError.textContent = '';
    routeSubmit.disabled = true;
    routeCancel.disabled = true;
    routeSubmit.textContent = 'Saving…';
    try {
      const response = await fetch(`${apiUrl}/saved-routes`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 201) {
        routeDialog.close();
        $('#statusText').textContent = `Saved route ${payload.origin_airport} → ${payload.destination_airport}.`;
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
      routeSubmit.textContent = 'Save route';
    }
  });
  $('#controls').addEventListener('submit', searchFlights);
  $('#originInput').addEventListener('input', updateBoard);
  $('#destInput').addEventListener('input', updateBoard);
  $('#swapBtn').addEventListener('click', () => {
    const origin = $('#originInput');
    const destination = $('#destInput');
    [origin.value, destination.value] = [destination.value, origin.value];
    updateBoard();
  });
  $$('.seg').forEach(segment => segment.addEventListener('click', event => {
    const button = event.target.closest('button[data-value]');
    if (!button) return;
    [...segment.querySelectorAll('button')].forEach(item => {
      item.classList.toggle('on', item === button);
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
