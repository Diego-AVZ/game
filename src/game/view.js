const q = (n) => Math.round(n * 100) / 100

export function capture(sim) {
  return {
    cols: sim.cols,
    rows: sim.rows,
    tiles: sim.tiles.join(''),
    missionIndex: sim.missionIndex,
    missionName: sim.missionName,
    levelName: sim.levelName,
    briefing: sim.briefing,
    tip: sim.tip,
    round: sim.round,
    phase: sim.phase,
    phaseTime: q(sim.phaseTime),
    time: q(sim.time),
    left: sim.tanks.filter((tank) => tank.team === 'enemy' && tank.alive).length,
    total: sim.enemyTotal,
    players: sim.tanks
      .filter((tank) => tank.team === 'player')
      .map((tank) => ({
        id: tank.ownerId,
        name: tank.name,
        slot: tank.slot,
        score: sim.scores[tank.ownerId] || 0,
        lives: tank.lives,
      })),
    tanks: sim.tanks.map((tank) => ({
      id: tank.id,
      kind: tank.kind,
      team: tank.team,
      owner: tank.ownerId,
      slot: tank.slot,
      name: tank.name || '',
      x: q(tank.x),
      y: q(tank.y),
      body: q(tank.body),
      turret: q(tank.turret),
      alive: tank.alive ? 1 : 0,
      inv: tank.invuln > 0 ? 1 : 0,
      hidden: tank.hidden ? 1 : 0,
    })),
    bullets: sim.bullets
      .filter((bullet) => !bullet.dead)
      .map((bullet) => ({
        id: bullet.id,
        x: q(bullet.x),
        y: q(bullet.y),
        vx: q(bullet.vx),
        vy: q(bullet.vy),
        rocket: bullet.rocket ? 1 : 0,
        foe: bullet.team === 'enemy' ? 1 : 0,
      })),
    mines: sim.mines.map((mine) => ({
      id: mine.id,
      x: q(mine.x),
      y: q(mine.y),
      fuse: q(mine.fuse),
    })),
    booms: sim.booms.map((boom) => ({
      id: boom.id,
      x: q(boom.x),
      y: q(boom.y),
      age: q(boom.age),
      life: boom.life,
      r: boom.r,
    })),
    sparks: sim.sparks.map((spark) => ({
      id: spark.id,
      x: q(spark.x),
      y: q(spark.y),
      age: q(spark.age),
      life: spark.life,
    })),
    texts: sim.texts.map((text) => ({
      text: text.text,
      x: q(text.x),
      y: q(text.y),
      age: q(text.age),
      life: text.life,
      color: text.color,
    })),
  }
}
