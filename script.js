(function () {
  const cards = document.querySelectorAll(".card");
  const startBtn = document.querySelector(".start-btn");
  const statusEl = document.getElementById("status");

  let selected = null;

  function setSelected(value) {
    selected = value;
    cards.forEach((btn) => {
      const isActive = btn.dataset.players === value;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-checked", isActive ? "true" : "false");
    });

    startBtn.disabled = selected === null;

    if (selected) {
      statusEl.textContent = `已选择：${selected} 人模式`;
    } else {
      statusEl.textContent = "";
    }
  }

  cards.forEach((btn) => {
    btn.addEventListener("click", () => {
      setSelected(btn.dataset.players);
    });

    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const list = Array.from(cards);
        const idx = list.indexOf(btn);
        const next = list[(idx + 1) % list.length];
        next.focus();
        setSelected(next.dataset.players);
      }
    });
  });

  startBtn.addEventListener("click", () => {
    if (!selected) return;
    statusEl.textContent = `准备进入 ${selected} 人模式…`;
    startBtn.disabled = true;
    // 预留：跳转到游戏页面。当前仅给出反馈。
    window.setTimeout(() => {
      statusEl.textContent = `✅ 已选择 ${selected} 人模式（游戏逻辑待实现）`;
      startBtn.disabled = false;
    }, 800);
  });
})();
