// Opens the Stay Layout viewer for the site's own listings.
// Prices and dates come from the database. "sample" rooms are stock photos and say so on screen;
// replace them here when a property sends its own pictures.
(function () {
    var NOTE = 'Sample photo to show the layout. Not an actual room at this property.';
    function own(label, file) { return { label: label, image: '/images/' + file, description: '' }; }
    function sample(label, file) { return { label: label, image: '/images/sample/' + file + '.jpg', description: NOTE }; }

    var LAYOUTS = {
        'The Residences at Goldwynn': {
            photo: 'goldwynn-card.jpg', area: [[17, 59], [29, 40], [69, 40], [80, 60], [71, 72], [55, 73]],
            rooms: [own('Living Room', 'goldwynn-hero.jpg'), sample('Bedroom', 'suite'), sample('Bathroom', 'suite-bath')] },
        'Baha Mar Resort': {
            photo: 'bahamar-card.jpg', area: [[20, 26], [27, 20], [79, 17], [90, 27], [90, 48], [20, 48]],
            rooms: [own('Living Room', 'bahamar-hero.jpg'), sample('Bedroom', 'guest'), sample('Bathroom', 'guest-bath')] },
        'Albany Resort & Marina': {
            photo: 'albany-card.jpg', area: [[1, 20], [35, 16], [70, 17], [99, 21], [99, 40], [85, 32], [15, 32], [1, 31]],
            rooms: [own('Balcony', 'albany-hero.jpg'), sample('Kitchen', 'kitchen'), sample('Bedroom', 'suite'), sample('Bathroom', 'suite-bath')] },
        'Exuma Cays Sailing Charter': {
            photo: 'exuma-charter-card.jpg', area: [[10, 80], [18, 58], [36, 61], [35, 68], [23, 85]],
            rooms: [own('On the Water', 'exuma-charter-hero.jpg'), sample('Deck', 'deck')] },
        'Harbour Island Pink Sand Villa': {
            photo: 'harbour-island-card.jpg', area: [[50, 31], [76, 28], [80, 19], [99, 12], [99, 46], [72, 46], [45, 49]],
            rooms: [own('Beachfront', 'harbour-island-hero.jpg'), sample('Terrace', 'terrace'), sample('Outdoor Dining', 'dining'), sample('Bedroom', 'guest')] }
    };

    var booked = {};
    function available(unit, dates) {
        if (!dates.in || !dates.out) return true;
        booked[unit.id] = booked[unit.id] || fetch('/availability?property_id=' + unit.id).then(function (r) {
            if (!r.ok) throw new Error('availability');
            return r.json();
        });
        return booked[unit.id].then(function (list) {
            return !list.some(function (d) { return d.date >= dates.in && d.date < dates.out; });
        }, function (err) { delete booked[unit.id]; throw err; });
    }
    function toStay(p) {
        var layout = LAYOUTS[p.name];
        return { id: p.id, name: p.name, island: p.island,
            exterior: { image: '/images/' + layout.photo, aspect: 1.5, hint: 'Select the highlighted area to look inside.',
                zones: [{ id: 'stay-' + p.id, label: p.name, unitId: p.id, points: layout.area }] },
            units: [{ id: p.id, name: p.name, island: p.island, floorLabel: p.island + ', Bahamas', nightlyRate: Number(p.price_per_night), gallery: layout.rooms }] };
    }
    function bookingPage(id) { window.location.href = '/property.html?id=' + id; }

    var viewer;
    window.openStay = function (id) {
        var list = (typeof allProperties !== 'undefined' && allProperties) || [];
        var p = list.filter(function (x) { return x.id === id; })[0];
        if (!p || !LAYOUTS[p.name] || !window.StayLayout) return bookingPage(id);
        if (!viewer) viewer = StayLayout.mount({ el: document.createElement('div'), availability: available, onReserve: function (unit) { bookingPage(unit.id); } });
        viewer.update([toStay(p)]);
        viewer.open(id);
    };
})();
