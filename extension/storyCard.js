// FOLLOWMATRIX — 1-Click 9:16 Luxury Neon Instagram Story Flex Card Generator
// Pure HTML5 Canvas (1080x1920) — 100% browser-local, zero external font/image CORS issues.

(function () {
  function drawRoundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function getGradeInfo(rate) {
    if (rate >= 90) {
      return {
        grade: "S+",
        label: "ELITE CIRCLE",
        color1: "#34d399",
        color2: "#fde047",
        glow: "rgba(52, 211, 153, 0.48)",
      };
    }
    if (rate >= 75) {
      return {
        grade: "A+",
        label: "STRONG RATIO",
        color1: "#38bdf8",
        color2: "#34d399",
        glow: "rgba(56, 189, 248, 0.45)",
      };
    }
    if (rate >= 55) {
      return {
        grade: "B+",
        label: "BALANCED ORBIT",
        color1: "#c084fc",
        color2: "#f472b6",
        glow: "rgba(192, 132, 252, 0.45)",
      };
    }
    if (rate >= 35) {
      return {
        grade: "C",
        label: "NEEDS CLEANUP",
        color1: "#fbbf24",
        color2: "#fb923c",
        glow: "rgba(251, 191, 36, 0.42)",
      };
    }
    return {
      grade: "D",
      label: "HEAVY IMBALANCE",
      color1: "#f87171",
      color2: "#f43f5e",
      glow: "rgba(244, 63, 94, 0.45)",
    };
  }

  function downloadFollowMatrixStoryCard(data) {
    const W = 1080;
    const H = 1920;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const followers = Number(data.followersCount || 0);
    const following = Number(data.followingCount || 0);
    const mutuals = Number(data.mutualsCount || 0);
    const nfb = Number(data.notFollowingBackCount || 0);
    const ydfb = Number(data.youDontFollowBackCount || 0);
    const verifiedCount = Number(data.verifiedCount || 0);
    const followBackRate =
      following > 0 ? Math.round((mutuals / following) * 100) : 100;
    const totalUnique = Math.max(followers + following - mutuals, 1);
    const reciprocity = Math.round((mutuals / totalUnique) * 100);
    const fanRatio =
      following > 0 ? (followers / following).toFixed(2) : String(followers);
    const grade = getGradeInfo(followBackRate);
    const handle = `@${String(data.accountName || "instagram_user").replace(/^@/, "")}`;

    // 1. Deep Cosmic Obsidian Base
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#060414");
    bgGrad.addColorStop(0.5, "#0b061d");
    bgGrad.addColorStop(1, "#040611");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Volumetric Ambient Aurora Orbs
    const orbs = [
      { x: 200, y: 280, r: 520, c: "rgba(168, 85, 247, 0.28)" },
      { x: 900, y: 540, r: 480, c: "rgba(236, 72, 153, 0.22)" },
      { x: 220, y: 1380, r: 480, c: "rgba(56, 189, 248, 0.18)" },
      { x: 860, y: 1620, r: 440, c: "rgba(16, 185, 129, 0.20)" },
    ];
    for (const o of orbs) {
      const g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.r);
      g.addColorStop(0, o.c);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // Subtle decorative geometric arcs
    ctx.save();
    ctx.strokeStyle = "rgba(192, 132, 252, 0.14)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(W / 2, 740, 460, 170, -0.14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
    ctx.beginPath();
    ctx.ellipse(W / 2, 740, 390, 130, 0.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 3. Top Header Brand — 3D Extruded FOLLOWMATRIX
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 72px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    // Extrusion depth
    for (let d = 7; d >= 1; d--) {
      ctx.fillStyle = `rgba(76, 29, 149, ${0.35 + (7 - d) * 0.08})`;
      ctx.fillText("FOLLOWMATRIX", W / 2, 188 + d * 2.2);
    }
    const titleGrad = ctx.createLinearGradient(220, 150, 860, 220);
    titleGrad.addColorStop(0, "#e879f9");
    titleGrad.addColorStop(0.45, "#fb7185");
    titleGrad.addColorStop(0.75, "#fde047");
    titleGrad.addColorStop(1, "#c084fc");
    ctx.fillStyle = titleGrad;
    ctx.fillText("FOLLOWMATRIX", W / 2, 188);

    // Subtitle & Handle Pill
    ctx.font = "700 26px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = "rgba(216, 180, 254, 0.78)";
    ctx.fillText("INSTAGRAM CONNECTION REPORT", W / 2, 252);

    const handleW = Math.min(Math.max(ctx.measureText(handle).width + 110, 320), 680);
    drawRoundRect(ctx, (W - handleW) / 2, 292, handleW, 66, 33);
    ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
    ctx.fill();
    ctx.strokeStyle = "rgba(192, 132, 252, 0.42)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = "800 32px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(handle, W / 2, 326);

    // 4. Giant Glowing Circular Health Score Gauge
    const cx = W / 2;
    const cy = 685;
    const ringR = 235;

    // Outer glass card behind ring
    drawRoundRect(ctx, 84, 405, W - 168, 560, 44);
    const heroCardGrad = ctx.createLinearGradient(84, 405, W - 84, 965);
    heroCardGrad.addColorStop(0, "rgba(255, 255, 255, 0.07)");
    heroCardGrad.addColorStop(1, "rgba(168, 85, 247, 0.05)");
    ctx.fillStyle = heroCardGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Base track arc
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
    ctx.lineWidth = 28;
    ctx.stroke();

    // Active glowing neon ring arc
    const startAng = -Math.PI / 2;
    const endAng = startAng + (Math.min(100, Math.max(4, followBackRate)) / 100) * Math.PI * 2;
    const arcGrad = ctx.createLinearGradient(cx - ringR, cy - ringR, cx + ringR, cy + ringR);
    arcGrad.addColorStop(0, grade.color1);
    arcGrad.addColorStop(1, grade.color2);
    ctx.save();
    ctx.shadowColor = grade.glow;
    ctx.shadowBlur = 36;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, startAng, endAng);
    ctx.strokeStyle = arcGrad;
    ctx.lineWidth = 28;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // Inside ring: Grade badge + huge %
    ctx.font = "900 44px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = grade.color1;
    ctx.fillText(`✦ ${grade.grade}`, cx, cy - 92);

    ctx.font = "900 124px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`${followBackRate}%`, cx, cy + 8);

    ctx.font = "800 28px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = "rgba(224, 231, 255, 0.78)";
    ctx.fillText("FOLLOW-BACK RATE", cx, cy + 92);

    // Grade label pill inside hero card bottom
    const gPillW = 360;
    drawRoundRect(ctx, cx - gPillW / 2, 886, gPillW, 52, 26);
    ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
    ctx.fill();
    ctx.strokeStyle = grade.color1;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = "800 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = grade.color2;
    ctx.fillText(grade.label, cx, 913);

    // 5. 2x2 Luxury Bento Stat Grid
    const gridX = 84;
    const gridY = 1005;
    const gap = 28;
    const cardW = (W - gridX * 2 - gap) / 2;
    const cardH = 215;

    const bento = [
      {
        label: "FOLLOWERS",
        val: followers.toLocaleString("en-US"),
        accent: "#c084fc",
        tint: "rgba(168, 85, 247, 0.16)",
        border: "rgba(168, 85, 247, 0.42)",
      },
      {
        label: "FOLLOWING",
        val: following.toLocaleString("en-US"),
        accent: "#f472b6",
        tint: "rgba(236, 72, 153, 0.16)",
        border: "rgba(236, 72, 153, 0.42)",
      },
      {
        label: "MUTUALS",
        val: mutuals.toLocaleString("en-US"),
        accent: "#4ade80",
        tint: "rgba(16, 185, 129, 0.17)",
        border: "rgba(52, 211, 153, 0.45)",
      },
      {
        label: "RECIPROCITY · RATIO",
        val: `${reciprocity}% · ${fanRatio}x`,
        accent: "#38bdf8",
        tint: "rgba(56, 189, 248, 0.16)",
        border: "rgba(56, 189, 248, 0.42)",
      },
    ];

    bento.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = gridX + col * (cardW + gap);
      const y = gridY + row * (cardH + gap);

      drawRoundRect(ctx, x, y, cardW, cardH, 32);
      const cg = ctx.createLinearGradient(x, y, x + cardW, y + cardH);
      cg.addColorStop(0, item.tint);
      cg.addColorStop(1, "rgba(255, 255, 255, 0.03)");
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = item.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.font = "800 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
      ctx.fillStyle = "rgba(224, 231, 255, 0.72)";
      ctx.fillText(item.label, x + 38, y + 66);

      ctx.font = "900 62px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
      ctx.fillStyle = item.accent;
      ctx.fillText(item.val, x + 38, y + 146);
    });

    // 6. Asymmetric Diff Strip (Don't Follow Back vs Fans vs Verified)
    const stripY = gridY + cardH * 2 + gap * 2;
    drawRoundRect(ctx, gridX, stripY, W - gridX * 2, 162, 32);
    ctx.fillStyle = "rgba(255, 255, 255, 0.045)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const cols3 = [
      { label: "DON'T FOLLOW BACK", val: String(nfb), color: "#fb7185" },
      { label: "YOU DON'T FOLLOW", val: String(ydfb), color: "#38bdf8" },
      { label: "VERIFIED ACCOUNTS", val: String(verifiedCount), color: "#0095F6" },
    ];
    const col3W = (W - gridX * 2) / 3;
    cols3.forEach((c, i) => {
      const cx3 = gridX + col3W * i + col3W / 2;
      if (i > 0) {
        ctx.beginPath();
        ctx.moveTo(gridX + col3W * i, stripY + 34);
        ctx.lineTo(gridX + col3W * i, stripY + 128);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.textAlign = "center";
      ctx.font = "900 54px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
      ctx.fillStyle = c.color;
      ctx.fillText(c.val, cx3, stripY + 68);
      ctx.font = "700 18px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
      ctx.fillStyle = "rgba(203, 213, 225, 0.72)";
      ctx.fillText(c.label, cx3, stripY + 120);
    });

    // 7. Luxury Branded Footer
    ctx.textAlign = "center";
    const dateStr = new Date(data.syncedAt || Date.now()).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    ctx.font = "700 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = "rgba(199, 210, 254, 0.65)";
    ctx.fillText(`Synced ${dateStr}  ·  100% Browser-Local Privacy`, W / 2, 1742);

    const footGrad = ctx.createLinearGradient(280, 1790, 800, 1840);
    footGrad.addColorStop(0, "#c084fc");
    footGrad.addColorStop(0.5, "#f472b6");
    footGrad.addColorStop(1, "#fbbf24");
    ctx.font = "900 32px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = footGrad;
    ctx.fillText("follomatrix.vercel.app  ·  @thefollowmatrix", W / 2, 1812);

    // Trigger instant PNG download
    const dataUrl = canvas.toDataURL("image/png");
    const safeAcct = String(data.accountName || "instagram").replace(/[^a-zA-Z0-9_.-]/g, "_");
    const datePart = new Date(data.syncedAt || Date.now()).toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `followmatrix-story-${safeAcct}-${datePart}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  window.FollowMatrixStoryCard = {
    downloadFollowMatrixStoryCard,
  };
})();
