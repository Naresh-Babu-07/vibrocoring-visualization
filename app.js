mapboxgl.accessToken = MAPBOX_TOKEN;

const { MapboxLayer } = deck;

// 1. 🔥 Modified to only include Light style
const MAP_STYLE = "mapbox://styles/mapbox/light-v11";

let selectedVCIndex = null;
let routeData = [];
let vcData = [];
let currentIndex = 0;

let timer = null;

function toDegreesMinutes(coord, isLat) {
  const absolute = Math.abs(coord);
  const degrees = Math.floor(absolute);
  const minutes = ((absolute - degrees) * 60).toFixed(2);
  const direction = isLat ? (coord >= 0 ? "N" : "S") : (coord >= 0 ? "E" : "W");
  return `${degrees}° ${minutes} ${direction}`;
}



const map = new mapboxgl.Map({
  container: "map",
  style: MAP_STYLE, // 🔥 Set default to Light
  center: [73.47, 3.99],
  zoom: 12,
  pitch: 45
});

// UI Elements
const playBtn = document.getElementById("play");
const pauseBtn = document.getElementById("pause");
const timeSlider = document.getElementById("timeSlider");
const currentTime = document.getElementById("currentTime");
// Note: mapStyleSelect is no longer needed but kept to avoid console errors if it exists in HTML
const mapStyleSelect = document.getElementById("mapStyle");
const vcListContainer = document.getElementById("vc-list");

const coordsDisplay = document.createElement("div");

Object.assign(coordsDisplay.style, {
  position: "absolute",
  bottom: "20px",
  right: "20px",
  background: "rgba(20, 20, 20, 0.85)",
  color: "white",
  padding: "10px 14px",
  borderRadius: "6px",
  fontSize: "13px",
  fontFamily: "monospace",
  zIndex: 1000,
  textAlign: "right",
  border: "1px solid rgba(255,255,255,0.2)"
});

document.body.appendChild(coordsDisplay)

// ---------------- HELPERS ----------------

function speedColor(speed) {
  if (speed < 2) return [255, 0, 0];
  if (speed <= 5) return [0, 255, 0];
  return [0, 0, 255];
}

function addLayer(layer) {
  if (map.getLayer(layer.id)) map.removeLayer(layer.id);
  if (map.getSource(layer.id)) map.removeSource(layer.id);
  map.addLayer(new MapboxLayer({ id: layer.id, ...layer }));
}

// ---------------- SELECTION LOGIC ----------------

function selectVC(index) {
  const vc = vcData[index];
  if (!vc) return;

  const bounds = new mapboxgl.LngLatBounds();
  vc.Polygon_Coords.forEach(p => bounds.extend([Number(p[0]), Number(p[1])]));

  map.fitBounds(bounds, {
    padding: 150,
    maxZoom: 18,
    duration: 1500
  });

  selectedVCIndex = index;
  update();

  document.querySelectorAll('.vc-item').forEach(el => el.classList.remove('active'));
  const activeEl = document.getElementById(`vc-item-${index}`);
  if (activeEl) {
    activeEl.classList.add('active');
    activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  setTimeout(() => {
    selectedVCIndex = null;
    update();
  }, 3000);
}

// ---------------- LOAD DATA ----------------

async function loadData() {
  try {
    routeData = await fetch("ais_data.json").then(r => r.json());
    vcData = await fetch("vc_data.json").then(r => r.json());

    vcListContainer.innerHTML = "";
    vcData.forEach((vc, i) => {
      const item = document.createElement("div");
      item.className = "vc-item";
      item.id = `vc-item-${i}`;
      item.innerHTML = `
        <strong>VC Point #${i + 1}</strong><br>
        <small>Confidence: ${vc.Confidence_Level}</small>
      `;
      item.onclick = () => selectVC(i);
      vcListContainer.appendChild(item);
    });

    if (routeData.length > 0) {
      map.jumpTo({ center: [routeData[0].Longitude, routeData[0].Latitude], zoom: 12 });
    }

    timeSlider.max = routeData.length - 1;
    update();
  } catch (err) {
    console.error("Data load error:", err);
  }
}

// ---------------- VC DRAW ----------------

function drawVC() {
  vcData.forEach((vc, i) => {
    let coords = vc.Polygon_Coords.map(p => [Number(p[0]), Number(p[1])]);
    const isSelected = selectedVCIndex === i;

    if (isSelected) {
        addLayer({
            id: `poly-highlight-${i}`,
            type: deck.PolygonLayer,
            data: [{ polygon: coords }],
            getPolygon: d => d.polygon,
            getFillColor: [255, 255, 255, 180],
            getLineColor: [255, 255, 255],
            lineWidthMinPixels: 8,
            parameters: { depthTest: false }
        });
    }

    addLayer({
      id: `poly-glow-${i}`,
      type: deck.PolygonLayer,
      data: [{ polygon: coords }],
      getPolygon: d => d.polygon,
      getFillColor: [255, 255, 255, 30],
      getLineColor: [255, 255, 255],
      lineWidthMinPixels: 4
    });

    let polyColor = vc.Confidence_Level === "HIGH" ? [0, 255, 0, 120] : [255, 0, 0, 120];
    addLayer({
      id: `poly-${i}`,
      type: deck.PolygonLayer,
      data: [{ polygon: coords }],
      getPolygon: d => d.polygon,
      getFillColor: polyColor,
      getLineColor: [0, 0, 0],
      lineWidthMinPixels: 2
    });
  });

  addLayer({
    id: "vc-vessel-icons",
    type: deck.IconLayer,
    data: vcData,
    pickable: true,
    onClick: info => { if (info.object) selectVC(vcData.indexOf(info.object)); },
    iconAtlas: "https://raw.githubusercontent.com/visgl/deck.gl-data/master/website/icon-atlas.png",
    iconMapping: { ship: { x: 0, y: 0, width: 128, height: 128 } },
    getIcon: () => "ship",
    getPosition: d => [Number(d.Longitude), Number(d.Latitude)],
    getSize: 30,
    getColor: [255, 255, 255],
    sizeMinPixels: 15,
    billboard: true
  });
}

// ---------------- UPDATE ----------------

function update() {
  const segments = routeData.slice(1).map((p, i) => ({
      path: [[routeData[i].Longitude, routeData[i].Latitude], [p.Longitude, p.Latitude]],
      speed: p.Speed
  }));

  addLayer({
    id: "route-full",
    type: deck.PathLayer,
    data: segments,
    getPath: d => d.path,
    getColor: d => speedColor(d.speed),
    widthMinPixels: 1.5,
    opacity: 0.4 // 🔥 Adjusted opacity specifically for Light style
  });

  const point = routeData[currentIndex];
  if (point) {
    addLayer({
      id: "vessel",
      type: deck.IconLayer,
      data: [{ pos: [point.Longitude, point.Latitude] }],
      iconAtlas: "https://raw.githubusercontent.com/visgl/deck.gl-data/master/website/icon-atlas.png",
      iconMapping: { ship: { x: 0, y: 0, width: 128, height: 128 } },
      getIcon: () => "ship",
      getPosition: d => d.pos,
      getSize: 45, // 🔥 Larger icon for better visibility on Light map
      getColor: [255, 50, 50], // 🔥 Red color for contrast
      billboard: true
    });
    currentTime.innerText = point.Timestamp;
  }

  drawVC();
  timeSlider.value = currentIndex;
}

// ---------------- CONTROLS ----------------

playBtn.onclick = () => {
  clearTimeout(timer);
  const run = () => {
    if (currentIndex < routeData.length - 1) {
      currentIndex++;
      update();
      timer = setTimeout(run, 150);
    }
  };
  run();
};

map.on("mousemove", (e) => {
  coordsDisplay.innerHTML = `
    ${toDegreesMinutes(e.lngLat.lat, true)}<br>
    ${toDegreesMinutes(e.lngLat.lng, false)}<br>
    <span style="opacity:0.7;font-size:11px">
      (${e.lngLat.lat.toFixed(6)}, ${e.lngLat.lng.toFixed(6)})
    </span>
  `;
});

pauseBtn.onclick = () => clearTimeout(timer);
timeSlider.oninput = e => { currentIndex = Number(e.target.value); update(); };

// 🔥 Removed style change listener
if (mapStyleSelect) {
    mapStyleSelect.style.display = "none";
}

map.on("load", loadData);