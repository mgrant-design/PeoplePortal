/* api/chatevents/index.js — where Google Chat sends the People Portal Chat app's events:
   added to a space, removed from one, or someone writing to it.

   POST /api/chatevents → 200 {} — the app says nothing back, whatever the event.

   The app only posts the portal's cards (api/_shared/gchat.js); it doesn't answer people.
   Google Chat still needs an address that answers before the app can be added to a
   space, so this is that address. It reads nothing from the request, writes nothing and
   reaches nothing, so there is nothing for a caller to get from it, and it needs no
   sign-in. */

module.exports = async function (context) {
  context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: {} };
};
