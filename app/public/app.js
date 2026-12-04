/* Basic flight search uses the local Python API. Other features are previews. */
(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const apiHost = location.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
  const apiUrl = `http://${apiHost}:5001/api`;

  function showView() {
    const routes = location.hash === '#routes';
    $('#view-explore').hidden = routes;
    $('#view-routes').hidden = !routes;
    $$('.tab').forEach(tab => tab.classList.toggle('active',
      tab.dataset.view === (routes ? 'routes' : 'explore')));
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
  $('#leaderboard').textContent = 'No fare data loaded.';
  $('#popularChips').textContent = 'No routes loaded.';
  $('#passes').textContent = 'Saved routes will appear here once the Python backend is connected.';
  $('#saveRouteBtn').disabled = true;
  $('#saveRouteBtn').title = 'Saving routes requires the Python backend.';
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
    comparison.hidden = true;
    $('#flightRows').replaceChildren();
    $('#flightTableWrap').hidden = true;
    if (![origin, destination].every(code => /^[A-Z0-9]{2,10}$/.test(code))) {
      status.textContent = 'Enter airport codes such as EWR and LAX.';
      return;
    }
    const button = $('#searchFlightsBtn');
    button.disabled = true;
    const compare = !$('#compareControls').hidden;
    comparison.hidden = !compare;
    try {
      await Promise.all([
        loadFlights(origin, destination, $('#airlineSelect'), status, $('#flightTableWrap'), $('#flightRows')),
        compare && loadFlights(origin, destination, $('#airlineSelectB'), $('#compareFlightStatus'),
          $('#compareFlightTableWrap'), $('#compareFlightRows')),
      ]);
    } finally {
      button.disabled = false;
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
  const submitSignIn = $('#submitSignIn');
  const cancelSignIn = $('#cancelSignIn');
  const showSignUp = $('#showSignUp');
  const signInError = $('#signInError');
  signInButton.addEventListener('click', () => signInDialog.showModal());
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
      const username = result.username || payload.email.trim();
      signInButton.querySelector('.user-name').textContent = username;
      signInButton.setAttribute('aria-label', `Signed in as ${username}. Switch account`);
      signInDialog.close();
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
  updateBoard();
  updateClock();
  loadAirlines();
  setInterval(updateClock, 15000);
})();
