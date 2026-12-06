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

  let directory = [], business, selected, dialog, contents, status;
  let loading = false;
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
      if (!directory.some(site => site.business === business)) business = directory[0]?.business;
      displayPins();
      if (dialog?.open) render();
    } catch (error) {
      directory = [];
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
