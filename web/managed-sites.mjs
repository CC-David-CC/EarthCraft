// SPDX-License-Identifier: MIT

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function installManagedSites({host, owner, root, workspace, signal, showPins, focusPin}) {
  const launcher = element('button', 'Work sites');
  launcher.type = 'button';
  launcher.className = 'earthcraft-sites-launcher';
  root.classList.add('earthcraft-workspace-sites');
  root.prepend(launcher);

  let directory = [], business, selected, dialog, contents, status, managing = false;
  let loading = false, canManage = false;
  const rows = () => directory.filter(site => site.business === business);
  const hasCoordinates = site => Number.isFinite(site.latitude) && Number.isFinite(site.longitude);
  const pins = () => rows().filter(hasCoordinates);
  const displayPins = () => showPins(pins().map(({id, name, latitude, longitude}) => ({id, name, latitude, longitude})));

  function button(text, act) {
    const item = element('button', text);
    item.type = 'button';
    item.onclick = async () => {
      try {
        await act();
      } catch (error) {
        if (status && !signal.aborted) status.textContent = error.message;
      }
    };
    return item;
  }

  function open() {
    if (dialog?.open) return;
    dialog = element('dialog');
    dialog.setAttribute('aria-label', 'Work sites');
    dialog.className = 'earthcraft-work-sites';
    contents = element('section');
    status = element('p');
    status.setAttribute('role', 'status');
    dialog.append(element('h2', 'Work sites'), status, contents, button('Close', () => dialog.close()));
    root.append(dialog);
    const opened = dialog;
    opened.addEventListener('close', () => {
      opened.remove();
      if (dialog === opened) {
        dialog = null;
        launcher.focus();
      }
    }, {once: true});
    dialog.showModal();
  }

  async function refresh() {
    if (loading || signal.aborted) return;
    loading = true;
    if (contents) contents.inert = true;
    try {
      const snapshot = await workspace().request('managed-sites', {resource: 'earthcraft'});
      if (signal.aborted) return;
      directory = snapshot.sites;
      canManage = snapshot.canManage;
      if (!directory.some(site => site.business === business)) business = directory[0]?.business;
      displayPins();
      if (dialog?.open) render();
    } catch (error) {
      directory = [];
      canManage = false;
      displayPins();
      if (dialog?.open) {
        render();
        status.textContent = error.message;
      }
    } finally {
      loading = false;
      if (contents) contents.inert = false;
    }
  }

  function render() {
    managing = false;
    status.textContent = '';
    const selector = element('select');
    selector.setAttribute('aria-label', 'Business');
    for (const [id, name] of new Map(directory.map(site => [site.business, site.businessName]))) {
      const option = element('option', name);
      option.value = id;
      selector.append(option);
    }
    selector.value = business ?? '';
    selector.onchange = () => {
      business = selector.value;
      selected = null;
      displayPins();
      render();
    };
    contents.replaceChildren(button('Refresh sites', refresh));
    if (canManage) contents.append(button('Manage store links', manage));
    if (selector.options.length) contents.append(selector);
    const site = rows().find(row => row.id === selected);
    if (!site) {
      const sites = rows();
      for (const row of sites) contents.append(button(
        row.name + (hasCoordinates(row) ? '' : ' · Needs coordinates'), () => select(row.id)));
      if (!sites.length) contents.append(element('p', 'No work sites are available to this account.'));
      return;
    }

    contents.append(button('All sites', () => { selected = null; render(); }), element('h3', site.name));
    if (hasCoordinates(site)) {
      contents.append(button('Show on globe', () => { focusPin(site.id); dialog.close(); }));
    } else contents.append(element('p', 'Needs coordinates'));
    if (site.property) contents.append(button('Open property', () => {
      dialog.close();
      host.desktop.openManagedRecord('property-management', site.property);
    }));
    if (site.servicePlan) contents.append(button('Open equipment history', () => {
      dialog.close();
      host.desktop.openManagedRecord('asset-register', {plan: site.servicePlan});
    }));
    if (site.inventory) contents.append(button('Open indoor stockroom', () => {
      dialog.close();
      host.desktop.openManagedRecord('inventory', site.inventory);
    }));
    for (const visit of site.visits) {
      const row = element('article');
      row.append(element('p', [visit.title, visit.date].filter(Boolean).join(' · ')),
        button('Open visit', () => {
          dialog.close();
          host.desktop.openManagedRecord('field-service', visit);
        }));
      contents.append(row);
    }
    for (const report of site.reports) {
      const row = element('article');
      row.append(element('p', report.title), button('Open report', async () => {
        const file = await workspace().read(report.file.path, {signal});
        workspace();
        if (file.sha256 !== report.file.sha256) throw Error('The approved PDF changed in My files. Refresh sites.');
        dialog?.close();
        host.desktop.openPdfPreview(owner, file.data, report.file.path);
      }));
      contents.append(row);
    }
  }

  function selectField(label, choices, empty) {
    const select = element('select');
    select.setAttribute('aria-label', label);
    if (empty) select.add(new Option(empty, ''));
    for (const [value, title] of choices) select.add(new Option(title, value));
    const field = element('label', label);
    field.append(select);
    return {field, select};
  }

  async function manage() {
    const request = (operation, fields) => workspace().request(operation, {resource: 'earthcraft', ...fields});
    const {businesses} = await request('store-link-options', {business: null});
    if (!dialog?.open || signal.aborted) return;
    if (!businesses.length) throw Error('Only store managers can change these links.');
    managing = true;
    const team = selectField('Store business', businesses.map(row => [row.id, row.name]));
    const pane = element('section');
    if (businesses.some(row => row.id === business)) team.select.value = business;
    contents.replaceChildren(button('Back to work sites', render), team.field, pane);
    let generation = 0;

    async function pickBusiness() {
      const current = ++generation;
      const teamId = team.select.value;
      pane.replaceChildren();
      const choices = await request('store-link-options', {business: teamId});
      if (current !== generation || !dialog?.open || !managing) return;
      const property = selectField('Saved property', choices.properties.map((row, index) =>
        [String(index), row.name + ' · ' + row.title]), 'Choose property');
      const plan = selectField('Equipment schedule', choices.plans.map(row =>
        [row.id, [row.name, row.serial].filter(Boolean).join(' · ')]), 'No equipment schedule');
      const stockroom = selectField('Saved stockroom', choices.stockrooms.map(row =>
        [row.id, row.title]), 'No stockroom');
      const route = element('section');
      let stops = [];

      function setRoute(initial = []) {
        stops = [];
        route.replaceChildren();
        const stock = choices.stockrooms.find(row => row.id === stockroom.select.value);
        if (!stock) return;
        const locations = stock.locations.map(location => [location.id, location.name]);
        function add(id = '') {
          const stop = selectField('Route stop ' + (stops.length + 1), locations, 'Choose location');
          stop.select.value = id;
          stops.push(stop.select);
          const remove = button('Remove stop', () => setRoute(stops.filter(item => item !== stop.select).map(item => item.value)));
          const row = element('p');
          row.append(stop.field, remove);
          route.insertBefore(row, addStop);
          addStop.disabled = stops.length >= Math.min(20, locations.length);
        }
        const addStop = button('Add route stop', () => add());
        route.append(addStop);
        for (const id of initial.length ? initial : ['']) add(id);
      }

      property.select.onchange = () => {
        const record = choices.properties[property.select.value];
        const saved = record && choices.links.find(row =>
          row.portfolio === record.project && row.book === record.book && row.property === record.id);
        plan.select.value = saved?.plan ?? '';
        stockroom.select.value = saved?.stockroom ?? '';
        setRoute(saved?.locations);
      };
      stockroom.select.onchange = () => setRoute();
      pane.append(property.field, plan.field, stockroom.field, route, button('Save store links', async () => {
        const record = choices.properties[property.select.value];
        if (!record) throw Error('Choose a saved property.');
        const locations = stops.map(stop => stop.value);
        if (stockroom.select.value && (!locations.length || locations.includes('') ||
            new Set(locations).size !== locations.length)) throw Error('Choose each route stop once.');
        const {project, book, id} = record;
        await request('save-store-link', {business: teamId, project, book, property: id,
          plan: plan.select.value || null, stockroom: stockroom.select.value || null, locations});
        if (!dialog?.open || signal.aborted) return;
        business = teamId;
        selected = null;
        await refresh();
      }));
    }

    team.select.onchange = () => { void pickBusiness().catch(error => { status.textContent = error.message; }); };
    await pickBusiness();
  }

  function select(id) {
    if (!rows().some(site => site.id === id)) return;
    selected = id;
    open();
    render();
  }

  launcher.addEventListener('click', () => {
    selected = null;
    open();
    render();
    void refresh();
  }, {signal});
  signal.addEventListener('abort', () => dialog?.close(), {once: true});
  return {select, displayPins};
}
