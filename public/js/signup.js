// Mailing-list sign-up for forms marked data-signup="<where>".
document.querySelectorAll("form[data-signup]").forEach(function (form) {
  var button = form.querySelector("button");
  var note = form.querySelector(".signup-msg");
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var email = form.querySelector('input[type="email"]').value.trim();
    var trap = form.querySelector('input[name="website"]');
    button.disabled = true;
    fetch("/api/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, source: form.dataset.signup, website: trap ? trap.value : "" }),
    })
      .then(function (r) {
        return r.json().then(function (d) {
          if (!r.ok) throw new Error(d.error || "Please try again.");
        });
      })
      .then(function () {
        button.textContent = "Thanks, you are on the list";
        if (note) note.textContent = "We'll email you festival news. To unsubscribe, write to submissions@cavicfestival.africa.";
      })
      .catch(function (err) {
        button.disabled = false;
        if (note) note.textContent = err.message || "Something went wrong. Please try again.";
      });
  });
});
