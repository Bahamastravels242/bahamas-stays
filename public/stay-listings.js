// Opens the Stay Layout floor plan for the site's own listings.
// Prices come from the database. Floor plans are illustrations, and "sample" rooms are stock photos
// that say so on screen; replace them here when a property sends its own.
(function () {
    var NOTE = 'Sample photo to show the layout. Not an actual room at this property.';
    function own(spot, label, file) { return { id: spot, label: label, image: '/images/' + file, description: '' }; }
    function sample(spot, label, file) { return { id: spot, label: label, image: '/images/sample/' + file + '.jpg', description: NOTE }; }

    // Where each room sits on the plan picture, in percent.
    var PLANS = {
        residence: { image: '/images/plans/residence.webp', aspect: 1818 / 1336, spots: {
            living: { x: 12.3, y: 11.9, w: 43.5, h: 27.2 },
            kitchen: { x: 55.8, y: 11.9, w: 32.7, h: 27.2 },
            bedroom: { x: 9.0, y: 39.1, w: 47.2, h: 32.0 },
            bathroom: { x: 56.3, y: 39.1, w: 35.3, h: 32.0 },
            terrace: { x: 6.2, y: 71.1, w: 88.4, h: 22.0 }
        } },
        catamaran: { image: '/images/plans/catamaran.webp', aspect: 1056 / 1440, spots: {
            deck: { x: 29.3, y: 8.1, w: 41.7, h: 17.8 },
            cockpit: { x: 8.8, y: 59.1, w: 82.3, h: 27.3 }
        } }
    };
    var LAYOUTS = {
        'The Residences at Goldwynn': { plan: 'residence', rooms: [
            own('living', 'Living Room', 'goldwynn-hero.jpg'), sample('kitchen', 'Kitchen', 'kitchen'), sample('bedroom', 'Bedroom', 'suite'),
            sample('bathroom', 'Bathroom', 'suite-bath'), sample('terrace', 'Terrace', 'terrace')] },
        'Baha Mar Resort': { plan: 'residence', rooms: [
            own('living', 'Living Room', 'bahamar-hero.jpg'), sample('kitchen', 'Kitchen', 'kitchen'), sample('bedroom', 'Bedroom', 'guest'),
            sample('bathroom', 'Bathroom', 'guest-bath'), sample('terrace', 'Terrace', 'dining')] },
        'Albany Resort & Marina': { plan: 'residence', rooms: [
            sample('living', 'Living & Dining', 'living-dining'), sample('kitchen', 'Kitchen', 'kitchen'), sample('bedroom', 'Bedroom', 'suite'),
            sample('bathroom', 'Bathroom', 'suite-bath'), own('terrace', 'Terrace', 'albany-hero.jpg')] },
        'Exuma Cays Sailing Charter': { plan: 'catamaran', rooms: [
            sample('deck', 'Front Deck', 'deck'), own('cockpit', 'On the Water', 'exuma-charter-hero.jpg')] },
        'Harbour Island Pink Sand Villa': { plan: 'residence', rooms: [
            sample('living', 'Living & Dining', 'living-dining'), sample('kitchen', 'Kitchen', 'kitchen'), sample('bedroom', 'Bedroom', 'guest'),
            sample('bathroom', 'Bathroom', 'guest-bath'), own('terrace', 'Beachfront Terrace', 'harbour-island-hero.jpg')] }
    };

    function toStay(p) {
        var layout = LAYOUTS[p.name], plan = PLANS[layout.plan];
        layout.rooms.forEach(function (r) { r.hotspot = plan.spots[r.id]; });
        return { id: p.id, name: p.name, island: p.island, floorLabel: p.island + ', Bahamas', nightlyRate: Number(p.price_per_night),
            plan: { image: plan.image, aspect: plan.aspect, rooms: layout.rooms } };
    }
    function bookingPage(id) { window.location.href = '/property.html?id=' + id; }

    var viewers = {};
    function viewerFor(perDay) {
        var key = perDay ? 'day' : 'night';
        if (!viewers[key]) {
            var labels = { hint: 'Sample floor plan. Choose a room to look inside.' };
            if (perDay) { labels.perNight = 'per day'; labels.nightly = 'Daily rate'; labels.total = 'Total per day'; }
            viewers[key] = StayLayout.mount({ el: document.createElement('div'), labels: labels, onReserve: function (unit) { bookingPage(unit.id); } });
        }
        return viewers[key];
    }
    window.openStay = function (id) {
        var list = (typeof allProperties !== 'undefined' && allProperties) || [];
        var p = list.filter(function (x) { return x.id === id; })[0];
        if (!p || !LAYOUTS[p.name] || !window.StayLayout) return bookingPage(id);
        var viewer = viewerFor(p.property_type === 'Boat Charter' || p.property_type === 'Diving');
        viewer.update([toStay(p)]);
        viewer.open(id);
    };
})();
