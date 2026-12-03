const carousel = document.getElementById("moduleCarousel");
const slides = Array.from(carousel.querySelectorAll(".module-slide"));
const dots = Array.from(document.querySelectorAll(".module-dot"));
const counter = document.getElementById("slideCounter");
const previousButton = document.getElementById("previousModule");
const nextButton = document.getElementById("nextModule");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let activeIndex = 0;
let scrollFrame = null;

function setActiveSlide(index) {
  activeIndex = Math.max(0, Math.min(index, slides.length - 1));

  slides.forEach((slide, slideIndex) => {
    const isActive = slideIndex === activeIndex;
    slide.setAttribute("aria-hidden", String(!isActive));
    slide.inert = !isActive;
  });

  dots.forEach((dot, dotIndex) => {
    dot.setAttribute("aria-pressed", String(dotIndex === activeIndex));
  });

  counter.innerHTML = `${String(activeIndex + 1).padStart(2, "0")} <span>/</span> ${String(slides.length).padStart(2, "0")}`;
}

function goToSlide(index) {
  const nextIndex = Math.max(0, Math.min(index, slides.length - 1));
  carousel.scrollTo({
    left: slides[nextIndex].offsetLeft,
    behavior: reducedMotion.matches ? "auto" : "smooth",
  });
  setActiveSlide(nextIndex);
}

previousButton.addEventListener("click", () => goToSlide(activeIndex - 1));
nextButton.addEventListener("click", () => goToSlide(activeIndex + 1));

dots.forEach((dot) => {
  dot.addEventListener("click", () => goToSlide(Number(dot.dataset.slide)));
});

carousel.addEventListener(
  "scroll",
  () => {
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(() => {
      const index = Math.round(carousel.scrollLeft / carousel.clientWidth);
      if (index !== activeIndex) setActiveSlide(index);
      scrollFrame = null;
    });
  },
  { passive: true },
);

carousel.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight") {
    event.preventDefault();
    goToSlide(activeIndex + 1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    goToSlide(activeIndex - 1);
  }
});

window.addEventListener("resize", () => goToSlide(activeIndex));

setActiveSlide(0);
