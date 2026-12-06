"""Signed, read-only site directory for the EarthCraft workspace."""

from webos_storage.policy import Denied, exact


def dispatch(store, principal, request):
    if principal.kind != 'registered' or request.get('resource') != 'earthcraft':
        raise Denied('Sign in to open managed sites')
    exact(request, ('resource', 'operation'))
    if request['operation'] != 'managed-sites':
        raise Denied('Unknown managed-site command')
    with store.tree(principal) as db:
        return db.execute('SELECT webos_earthcraft.managed_sites()').fetchone()[0]
