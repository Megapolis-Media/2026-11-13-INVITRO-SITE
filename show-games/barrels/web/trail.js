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

  function add(x, y, size, snow, back, landing = false) {
    const speed = size * (landing ? random(-.42, .65) : random(.12, .5));
    const drift = size * (landing ? random(-.45, .45) : random(-.15, .15));
    particles.push({
      x, y, snow,
      size: size * (snow ? random(.027, .054) : random(.018, .046)),
      vx: back.x * speed - back.y * drift,
      vy: back.y * speed + back.x * drift - size * (landing ? .28 : .09),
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
    const { piece, size, back } = follower;
    const point = center(piece);
    const margin = size * .5;
    if (previous && point.x > -margin && point.x < area.width + margin && point.y > -margin && point.y < area.height + margin) {
      const dx = previous.x - point.x;
      const dy = previous.y - point.y;
      const travelled = Math.max(0, back.x * dx + back.y * dy);
      const spacing = Math.max(10, size * .115);
      const count = Math.min(7, Math.floor((travelled + carried) / spacing));
      for (let index = 0; index < count; index += 1) {
        const offset = size * random(.29, .48);
        const spread = size * random(-.25, .24);
        const x = point.x + dx * (index / count) + back.x * offset - back.y * spread;
        const y = point.y + dy * (index / count) + back.y * offset + back.x * spread;
        add(x, y, size, false, back);
        if (Math.random() < .74) add(x + back.y * size * .04, y - back.x * size * .04, size, true, back);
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
    follow(piece, size, back) {
      follower = { piece, size, back };
      previous = center(piece);
      carried = 0;
      if (frame) return;
      canvas.hidden = false;
      resize();
      frame = requestAnimationFrame(paint);
    },
    land(piece, size) {
      const { back } = follower;
      follower = undefined;
      const { x, y } = center(piece);
      for (let index = 0; index < 10; index += 1) {
        const offset = size * random(.18, .45);
        const spread = size * random(-.22, .22);
        add(x + back.x * offset - back.y * spread, y + back.y * offset + back.x * spread,
          size, index % 3 === 0, back, true);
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
