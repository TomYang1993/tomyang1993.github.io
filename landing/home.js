// Preserve bookmarks to the project sections of the previous homepage.
function followProjectBookmark() {
  if (['#wtf', '#liuzi', '#frontdesk'].includes(location.hash)) {
    location.replace('rationality/' + location.hash);
  } else if (location.hash === '#orbit') {
    location.replace('sensibility/');
  }
}
followProjectBookmark();
window.addEventListener('hashchange', followProjectBookmark);

const sides = [...document.querySelectorAll('.side')];
const body = document.body;
const sound = document.getElementById('sound');
sound.hidden = !window.AudioContext;
let audio;

function play(notes) {
  if (!audio || sound.ariaPressed !== 'true') return;
  notes.forEach((note, i) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const time = audio.currentTime + i * .075;
    osc.type = 'sine';
    osc.frequency.value = note;
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(.12, time + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, time + .25);
    osc.connect(gain).connect(audio.destination);
    osc.start(time);
    osc.stop(time + .27);
  });
}

sound.onclick = () => {
  audio ??= new AudioContext();
  audio.resume();
  sound.ariaPressed = String(sound.ariaPressed !== 'true');
  sound.querySelector('span').textContent = sound.ariaPressed === 'true' ? 'Sound on' : 'Sound off';
  play([523, 784]);
};

function highlight(side) {
  const key = side?.dataset.side;
  if (!key) {
    delete body.dataset.active;
  } else if (body.dataset.active !== key) {
    body.dataset.active = key;
    play(key === 'art' ? [523, 659] : [587, 880]);
  }
}

sides.forEach(side => {
  side.onpointerenter = () => highlight(side);
  side.onpointerleave = () => highlight(document.querySelector('.side:focus-visible'));
  side.onfocus = () => highlight(side);
  side.onblur = () => highlight();
});

document.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    sides[Number(event.key === 'ArrowRight')].focus();
  }
});

drawLetterpress(document.getElementById('phase'), matchMedia('(prefers-reduced-motion: reduce)'));
