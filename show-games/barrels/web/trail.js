const tau = Math.PI * 2;
const random = (min, max) => min + Math.random() * (max - min);

function snowflake(context, radius) {
  context.beginPath();
  for (let arm = 0; arm < 6; arm += 1) {
    context.moveTo(0, 0);
    context.lineTo(radius, 0);
    context.moveTo(radius * .88, -radius * .26);
    context.lineTo(radius * .58, 0);
    context.lineTo(radius * .88, radius * .26);
    context.rotate(tau / 6);
  }
  context.lineWidth = Math.max(.7, radius * .13);
  context.strokeStyle = '#e5f7ff';
  context.stroke();
}

function sparkle(context, radius, color) {
  const narrow = radius * .19;
  context.beginPath();
  context.moveTo(0, -radius);
  context.lineTo(narrow, -narrow);
  context.lineTo(radius * .8, 0);
  context.lineTo(narrow, narrow);
  context.lineTo(0, radius);
  context.lineTo(-narrow, narrow);
  context.lineTo(-radius * .8, 0);
  context.lineTo(-narrow, -narrow);
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

export function createBarrelTrail(canvas) {
  const context = canvas.getContext('2d');
  if (!context) return { follow() {}, land() {}, clear() {} };

  const particles = [];
  let follower;
  let previous;
  let carried = 0;
  let frame = 0;
  let lastTime = 0;
  let area;

  function add(x, y, size, snow, landing = false) {
    particles.push({
      x, y, snow,
      size: size * (snow ? random(.027, .054) : random(.018, .046)),
      vx: size * (landing ? random(-.42, .65) : random(.12, .5)),
      vy: size * (landing ? random(-.6, -.19) : random(-.31, .05)),
      angle: random(0, tau), spin: random(-1.6, 1.6),
      lifetime: random(.42, .76), age: 0,
      color: Math.random() < .25 ? '#ffe4a8' : '#f5fbff',
    });
  }

  function center(piece) {
    const bounds = piece.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  }

  function emit() {
    const { piece, size } = follower;
    const point = center(piece);
    if (previous && point.x < area.width + size * .5) {
      const travelled = Math.max(0, previous.x - point.x);
      const spacing = Math.max(10, size * .115);
      const count = Math.min(7, Math.floor((travelled + carried) / spacing));
      for (let index = 0; index < count; index += 1) {
        const x = point.x + travelled * (index / count) + size * random(.29, .48);
        add(x, point.y + size * random(-.19, .21), size, false);
        if (Math.random() < .74) add(x, point.y + size * random(-.25, .24), size, true);
      }
      carried = (travelled + carried) % spacing;
    }
    previous = point;
  }

  function resize() {
    area = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(area.width * scale);
    canvas.height = Math.round(area.height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function paint(time) {
    frame = 0;
    const elapsed = lastTime ? Math.min((time - lastTime) / 1000, .05) : 0;
    lastTime = time;
    if (follower) emit();
    context.clearRect(0, 0, area.width, area.height);
    for (let index = particles.length - 1; index >= 0; index -= 1) {
      const particle = particles[index];
      particle.age += elapsed;
      if (particle.age >= particle.lifetime) {
        particles.splice(index, 1);
        continue;
      }
      const age = particle.age / particle.lifetime;
      const fade = Math.min(1, age * 10) * (1 - age) ** 1.4;
      context.save();
      context.globalAlpha = fade * (particle.snow ? .88 : 1);
      context.translate(particle.x + particle.vx * particle.age, particle.y + particle.vy * particle.age - area.top);
      context.rotate(particle.angle + particle.spin * particle.age);
      const size = particle.size * (1 - .25 * age);
      if (particle.snow) snowflake(context, size);
      else sparkle(context, size, particle.color);
      context.restore();
    }
    if (follower || particles.length) frame = requestAnimationFrame(paint);
    else {
      lastTime = 0;
      canvas.hidden = true;
    }
  }

  addEventListener('resize', () => { if (!canvas.hidden) resize(); });

  return {
    follow(piece, size) {
      follower = { piece, size };
      previous = center(piece);
      carried = 0;
      if (frame) return;
      canvas.hidden = false;
      resize();
      frame = requestAnimationFrame(paint);
    },
    land(piece, size) {
      follower = undefined;
      const { x, y } = center(piece);
      for (let index = 0; index < 10; index += 1) {
        add(x + size * random(.18, .45), y + size * random(.08, .3), size, index % 3 === 0, true);
      }
    },
    clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
      follower = undefined;
      particles.length = 0;
      canvas.hidden = true;
    },
  };
}
