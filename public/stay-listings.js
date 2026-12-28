// Opens a listing directly on its full-screen room pictures.
// "sample" rooms are stock photos and say so on screen; replace them here when a property sends its own.
(function () {
    var NOTE = 'Sample photo to show the layout. Not an actual room at this property.';
    function own(label, file) { return { label: label, image: '/images/' + file, description: '' }; }
    function sample(label, file) { return { label: label, image: '/images/sample/' + file + '.jpg', description: NOTE }; }

    var ROOMS = {
        'The Residences at Goldwynn': [
            own('Living Room', 'goldwynn-hero.jpg'), sample('Kitchen', 'kitchen'), sample('Bedroom', 'suite'),
            sample('Bathroom', 'suite-bath'), sample('Terrace', 'terrace')],
        'Baha Mar Resort': [
            own('Living Room', 'bahamar-hero.jpg'), sample('Kitchen', 'kitchen'), sample('Bedroom', 'guest'),
            sample('Bathroom', 'guest-bath'), sample('Terrace', 'dining')],
        'Albany Resort & Marina': [
            sample('Living & Dining', 'living-dining'), sample('Kitchen', 'kitchen'), sample('Bedroom', 'suite'),
            sample('Bathroom', 'suite-bath'), own('Terrace', 'albany-hero.jpg')],
        'Exuma Cays Sailing Charter': [
            sample('Front Deck', 'deck'), own('On the Water', 'exuma-charter-hero.jpg')],
        'Harbour Island Pink Sand Villa': [
            sample('Living & Dining', 'living-dining'), sample('Kitchen', 'kitchen'), sample('Bedroom', 'guest'),
            sample('Bathroom', 'guest-bath'), own('Beachfront Terrace', 'harbour-island-hero.jpg')]
    };

    function bookingPage(id) { window.location.href = '/property.html?id=' + id; }

    var viewer;
    window.openStay = function (id) {
        var list = (typeof allProperties !== 'undefined' && allProperties) || [];
        var p = list.filter(function (x) { return x.id === id; })[0];
        if (!p || !ROOMS[p.name] || !window.StayLayout) return bookingPage(id);
        if (!viewer) viewer = StayLayout.mount({ el: document.createElement('div'), labels: { closeGallery: '\u2190 Back to stays' }, onReserve: function (unit) { bookingPage(unit.id); } });
        viewer.update([{ id: p.id, name: p.name, island: p.island, floorLabel: p.island + ', Bahamas', gallery: ROOMS[p.name] }]);
        viewer.open(id);
    };
})();
