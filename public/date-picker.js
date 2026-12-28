// Open the browser's calendar when any part of a date box is clicked.
document.addEventListener('click', function (event) {
    var box = event.target.closest('.search-field, .booking-field, .sl-dates label');
    var input = box && box.querySelector('input[type="date"]');
    if (!input || input.disabled || input.readOnly) return;
    input.focus();
    try {
        if (input.showPicker) input.showPicker();
    } catch (err) {
        // Older browsers: the date can still be typed.
    }
});
