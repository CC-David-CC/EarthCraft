"""Signed site directory for the EarthCraft workspace."""

from uuid import UUID

from webos_storage.policy import Denied, exact


def identifier(value):
    try:
        if isinstance(value, str) and str(UUID(value)) == value:
            return value
    except ValueError:
        pass
    raise Denied('Choose a saved business or record')


def record_key(value):
    if not isinstance(value, str) or not value or len(value) > 128 or '\x00' in value:
        raise Denied('Choose a saved property or location')
    return value


def dispatch(store, principal, request):
    if principal.kind != 'registered' or request.get('resource') != 'earthcraft':
        raise Denied('Sign in to open managed sites')
    envelope = ('resource', 'operation')
    operation = request.get('operation')
    if operation == 'managed-sites':
        exact(request, envelope)
        with store.tree(principal) as db:
            sites = db.execute('SELECT webos_earthcraft.managed_sites()').fetchone()[0]['sites']
            stores = db.execute('SELECT webos_earthcraft.store_sites()').fetchone()[0]
            can_manage = bool(db.execute('SELECT webos_earthcraft.store_link_options(NULL)').fetchone()[0]['businesses'])
        directory = {site['id']: site for site in sites}
        for linked in stores:
            site = directory.setdefault(linked['id'], linked)
            if site is not linked:
                visits = {visit['assignment']: visit for visit in site['visits'] + linked['visits']}
                site.update({key: linked[key] for key in ('servicePlan', 'inventory')})
                site['visits'] = list(visits.values())
        return {'sites': sorted(directory.values(), key=lambda site:(site['businessName'],site['name'],site['id'])),
                'canManage': can_manage}
    if operation == 'store-link-options':
        exact(request, (*envelope, 'business'))
        business = request['business']
        with store.tree(principal) as db:
            return db.execute('SELECT webos_earthcraft.store_link_options(%s::uuid)',
                (identifier(business) if business is not None else None,)).fetchone()[0]
    if operation == 'save-store-link':
        exact(request, (*envelope, 'business', 'project', 'book', 'property', 'plan', 'stockroom', 'locations'))
        plan, stockroom, route = (request[key] for key in ('plan', 'stockroom', 'locations'))
        if not isinstance(route, list) or len(route) > 20 or bool(route) != (stockroom is not None):
            raise Denied('Choose the saved stockroom and its route')
        with store.mutation(principal) as db:
            return db.execute('SELECT webos_earthcraft.save_store_link(%s,%s,%s,%s,%s,%s,%s::text[])',
                (identifier(request['business']), identifier(request['project']), record_key(request['book']),
                 record_key(request['property']), identifier(plan) if plan is not None else None,
                 identifier(stockroom) if stockroom is not None else None, [record_key(key) for key in route])).fetchone()[0]
    raise Denied('Unknown managed-site command')
