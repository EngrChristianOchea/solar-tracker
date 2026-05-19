import React, { useEffect, useMemo, useState } from "react";
import {
  Download,
  Moon,
  Palette,
  Activity,
} from "lucide-react";
import {
  BatteryCharging,
  Cloud,
  CloudDrizzle,
  CloudRain,
  CloudSun,
  MapPin,
  PhilippinePeso,
  RefreshCw,
  Save,
  Settings,
  Sun,
  SunMedium,
  Zap,
  Clock,
  Plus,
  Trash2,
} from "lucide-react";

const TIMEZONE = "Asia/Manila";

const defaultSettings = {
  setupName: "Christian's Solar Tracker",
  setupDetails: "Home solar monitoring dashboard",
  inverterType: "HMX ECO-II 6.2k PLUS Hybrid Off-Grid Inverter",
  inverterRatingKw: 6.2,
  panelBrandModel: "Anern ANM-ND620W N-Type Bifacial Dual Glass",
  panelCount: 4,
  panelWattage: 620,
  panelVmp: 40.82,
  panelImp: 15.19,
  rate: 12,
  panelKw: 2.48,
  efficiency: 0.75,
  batteryBrandModel: "Dragon Power 48V 200Ah",
  batteryVoltage: 48,
  batteryAh: 200,
  batteryKwh: 9.6,
  batterySoc: 25,
  plannedDayLoadKw: 0.6,
  latitude: 10.2925729,
  longitude: 123.9884345,
};

const defaultRows = [
  { date: "05/08/26", harvest: 7.1, energyRecorded: 4.5 },
  { date: "05/09/26", harvest: 9.2, energyRecorded: 8.5 },
  { date: "05/10/26", harvest: 10.35, energyRecorded: 13.5 },
  { date: "5/11/26: 8:00 PM", harvest: 7.01, energyRecorded: 20 },
  { date: "5/12/26: 9:30 PM", harvest: 7.12, energyRecorded: 26.22 },
  { date: "5/13/26: 7:54 PM", harvest: 6.93, energyRecorded: 32 },
  { date: "5/14/26: 8:11 PM", harvest: 6.82, energyRecorded: 37.2 },
  { date: "5/15/26: 11:21 PM", harvest: 7.09, energyRecorded: 45.59 },
  { date: "5/16/26: 8:20 PM", harvest: 8.58, energyRecorded: 51.83 },
];

const weatherMap = {
  0: "Clear sky",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  80: "Rain showers",
  81: "Rain showers",
  82: "Heavy showers",
  95: "Thunderstorm",
  96: "Storm + hail",
  99: "Storm + hail",
};

function round(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(digits));
}

function calculatePanelKw(settings) {
  return round((Number(settings.panelCount) * Number(settings.panelWattage)) / 1000, 3);
}

function calculateBatteryKwh(settings) {
  return round((Number(settings.batteryVoltage) * Number(settings.batteryAh)) / 1000, 2);
}

function buildLoadSteps() {
  const steps = [];
  for (let watts = 0; watts <= 6000; watts += 500) {
    steps.push({ watts, kw: watts / 1000 });
  }
  return steps;
}

function nowManilaStamp() {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: TIMEZONE,
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

function shortDate(dateText) {
  const d = new Date(dateText);
  if (Number.isNaN(d.getTime())) return dateText?.slice(0, 8) || "";
  return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: TIMEZONE }).format(d);
}

function estimateEffectivePSH(sunshineHours, rainChance) {
  // Open-Meteo sunshine_duration is bright-sun time, not full-output solar time.
  // This converts it to a more realistic peak-sun-hour estimate for Cebu conditions.
  const basePSH = Math.min(sunshineHours * 0.42, 5.5);
  const rainDerate = rainChance >= 80 ? 0.55 : rainChance >= 60 ? 0.7 : rainChance >= 40 ? 0.82 : 1;
  return round(basePSH * rainDerate, 2);
}

function getSunQuality(effectivePSH) {
  if (effectivePSH >= 4.8) return "Excellent";
  if (effectivePSH >= 3.5) return "Good";
  if (effectivePSH >= 2.2) return "Fair";
  return "Low";
}

function getWeatherStyle(code) {
  if ([0, 1].includes(code)) return { icon: <Sun />, className: "sunny" };
  if ([2, 3].includes(code)) return { icon: <CloudSun />, className: "cloudy" };
  if ([51, 53, 55].includes(code)) return { icon: <CloudDrizzle />, className: "drizzle" };
  if ([61, 63, 65, 80, 81, 82].includes(code)) return { icon: <CloudRain />, className: "rain" };
  if ([95, 96, 99].includes(code)) return { icon: <Zap />, className: "storm" };
  return { icon: <Cloud />, className: "cloudy" };
}

function buildAiAnalysis(forecast, settings, totals) {
  const today = forecast[0];
  const tomorrow = forecast[1];
  if (!tomorrow) {
    return {
      title: "Waiting for forecast data",
      message: "Open-Meteo forecast is still loading. The analysis will update automatically once weather data is available.",
      bullets: [],
      confidence: 0,
    };
  }

  const todayRain = Number(today?.rain ?? tomorrow.rain);
  const tomorrowRain = Number(tomorrow.rain ?? 0);
  const effectivePSH = Number(tomorrow.effectivePSH ?? 0);
  const tomorrowHarvest = Number(tomorrow.expectedHarvest ?? 0);
  const plannedLoad = Math.max(0, Number(settings.plannedDayLoadKw) || 0);
  const batterySoc = Math.min(100, Math.max(0, Number(settings.batterySoc || 0)));

  // Battery energy needed from current SOC to 100%.
  // Estimate charging behavior assuming battery recovery from 25% to 100%
  // instead of using current displayed SOC directly.
  const assumedStartSoc = 25;
  const targetSoc = 100;
  const batteryNeededKwh = Math.max(
    0,
    settings.batteryKwh * ((targetSoc - assumedStartSoc) / 100)
  );

  // Realistic solar charging power cap.
  // Your 2.48kW array rarely provides full rated output continuously due to heat, angle, clouds, MPPT/cable losses.
  // 82% of array size is used as a strong-sun practical ceiling.
  const clearSkyChargePower = settings.panelKw * 0.82;

  // Weather derate based on effective PSH and rain probability.
  const weatherPowerFactor = effectivePSH >= 4.8 ? 1 : effectivePSH >= 3.5 ? 0.85 : effectivePSH >= 2.2 ? 0.65 : 0.45;
  const rainPowerFactor = tomorrowRain >= 80 ? 0.55 : tomorrowRain >= 60 ? 0.7 : tomorrowRain >= 40 ? 0.85 : 1;

  // Practical average charging power during the best solar window.
  const realisticSolarChargePower = round(clearSkyChargePower * weatherPowerFactor * rainPowerFactor, 2);

  // Daytime load reduces the remaining power available for battery charging.
  const netChargingPower = round(Math.max(0, realisticSolarChargePower - plannedLoad), 2);

  // Charging time must use kWh needed divided by real net kW charging power.
  const chargeHours = netChargingPower > 0 ? batteryNeededKwh / netChargingPower : Infinity;
  const canFullCharge = batteryNeededKwh === 0 || (netChargingPower > 0 && chargeHours <= Math.max(1, effectivePSH + 1));

  const rainText = tomorrowRain < todayRain
    ? "less likely to rain"
    : tomorrowRain > todayRain
      ? "more likely to rain"
      : "about the same rain chance";

  const sunText = effectivePSH >= 4.8
    ? "excellent solar charging is expected"
    : effectivePSH >= 3.5
      ? "good solar charging is expected"
      : effectivePSH >= 2.2
        ? "moderate solar charging is expected"
        : "weak solar charging is expected";

  let recommendation = "Use normal loads and continue monitoring battery SOC.";
  if (batteryNeededKwh === 0) {
    recommendation = "Battery is already full based on the entered SOC. Prioritize using daytime loads while solar is available.";
  } else if (tomorrowRain <= 40 && effectivePSH >= 3.5 && canFullCharge) {
    recommendation = "You may maximize battery usage tonight because tomorrow has enough solar potential to recover the battery.";
  } else if (tomorrowRain >= 70 || effectivePSH < 2.2 || netChargingPower <= 0) {
    recommendation = "Conserve battery tonight and avoid heavy loads because tomorrow may have weak or insufficient charging.";
  } else if (!canFullCharge) {
    recommendation = "Use battery moderately tonight. Tomorrow can recharge part of the battery, but full charge may require lower daytime load.";
  }

  const chargeText = batteryNeededKwh === 0
    ? "Battery is already at 100% based on the entered SOC."
    : netChargingPower <= 0
      ? `At ${plannedLoad} kW daytime load, there may be no spare solar power left for charging.`
      : canFullCharge
        ? `Battery can charge from approximately 25% to 100% in about ${round(chargeHours, 1)} hrs at ${plannedLoad} kW daytime load.`
        : `At ${plannedLoad} kW daytime load, estimated charging time from 25% to 100% is ${round(chargeHours, 1)} hrs, so full charge may be difficult.`;

  const confidence = Math.min(95, Math.max(55, Math.round(70 + effectivePSH * 4 - tomorrowRain * 0.25)));

  return {
    title: "AI Suggestion & Analysis",
    message: `Tomorrow will be ${rainText}, and ${sunText}.`,
    bullets: [
      `Expected harvest tomorrow: ${round(tomorrowHarvest, 2)} kWh using ${round(effectivePSH, 2)} effective peak sun hours.`,
      `Battery energy needed from ${batterySoc}% to 100%: ${round(batteryNeededKwh, 2)} kWh.`,
      `Realistic solar charging power: about ${realisticSolarChargePower} kW before load, ${netChargingPower} kW after load.`,
      chargeText,
      recommendation,
    ],
    confidence,
  };
}
function buildHourlySolarCurve(todayForecast, settings, derivedPanelKw) {
  const psh = todayForecast?.effectivePSH || 0;
  const expectedHarvest = todayForecast?.expectedHarvest || 0;

  const profile = [
    { hour: "6AM", factor: 0.05 },
    { hour: "7AM", factor: 0.12 },
    { hour: "8AM", factor: 0.28 },
    { hour: "9AM", factor: 0.55 },
    { hour: "10AM", factor: 0.78 },
    { hour: "11AM", factor: 0.95 },
    { hour: "12PM", factor: 1.0 },
    { hour: "1PM", factor: 0.92 },
    { hour: "2PM", factor: 0.72 },
    { hour: "3PM", factor: 0.48 },
    { hour: "4PM", factor: 0.25 },
    { hour: "5PM", factor: 0.1 },
    { hour: "6PM", factor: 0.03 },
  ];

  const totalFactor = profile.reduce((sum, h) => sum + h.factor, 0);

  return profile.map((item) => {
    const hourlyKwh = totalFactor > 0 ? expectedHarvest * (item.factor / totalFactor) : 0;
    const pvKw = Math.min(derivedPanelKw, hourlyKwh);
    const loadKw = Number(settings.plannedDayLoadKw) || 0;
    const batteryChargeKw = Math.max(0, pvKw - loadKw);

    return {
      hour: item.hour,
      pvKw: round(pvKw, 2),
      hourlyKwh: round(hourlyKwh, 2),
      loadKw: round(loadKw, 2),
      batteryChargeKw: round(batteryChargeKw, 2),
      psh,
    };
  });
}

function getWeatherSeverity(day) {
  if (!day) return { label: "Loading", className: "severityNeutral", message: "Waiting for forecast." };

  if (day.rain >= 80 || day.effectivePSH < 1.5) {
    return {
      label: "Critical",
      className: "severityCritical",
      message: "Very weak charging expected.",
    };
  }

  if (day.rain >= 60 || day.effectivePSH < 2.2) {
    return {
      label: "Weak",
      className: "severityWeak",
      message: "Battery conservation recommended.",
    };
  }

  if (day.effectivePSH >= 4.5 && day.rain <= 30) {
    return {
      label: "Excellent",
      className: "severityExcellent",
      message: "Strong charging expected.",
    };
  }

  if (day.effectivePSH >= 3.5) {
    return {
      label: "Good",
      className: "severityGood",
      message: "Good usable solar expected.",
    };
  }

  return {
    label: "Moderate",
    className: "severityModerate",
    message: "Usable but limited solar conditions.",
  };
}
export default function SolarTrackerApp() {
  const [settings, setSettings] = useState(() => {
    const saved = localStorage.getItem("solarTrackerSettings");
    return saved ? JSON.parse(saved) : defaultSettings;
  });
const [theme, setTheme] = useState(() => {
  return localStorage.getItem("solarTrackerTheme") || "light";
});

useEffect(() => {
  localStorage.setItem("solarTrackerTheme", theme);
}, [theme]);
  const [draftSettings, setDraftSettings] = useState(settings);
  const [showSettings, setShowSettings] = useState(false);
  const [activeToolTab, setActiveToolTab] = useState("batteryTime");
  const [batteryCalc, setBatteryCalc] = useState({
    startPercent: 100,
    finishPercent: 25,
    loadWatts: 500,
    batteryAh: defaultSettings.batteryAh,
    batteryVoltage: defaultSettings.batteryVoltage,
  });
  const [solarChargeCalc, setSolarChargeCalc] = useState({
    panelWattage: defaultSettings.panelWattage,
    panelCount: defaultSettings.panelCount,
    loadWhileChargingWatts: 600,
    batteryAh: defaultSettings.batteryAh,
    batteryVoltage: defaultSettings.batteryVoltage,
    startPercent: 25,
    targetPercent: 100,
    efficiency: 0.75,
  });

  const [rows, setRows] = useState(() => {
    const saved = localStorage.getItem("solarTrackerRows");
    return saved ? JSON.parse(saved) : defaultRows;
  });

  const [forecast, setForecast] = useState([]);
  const derivedPanelKw = calculatePanelKw(settings);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [weatherError, setWeatherError] = useState("");

  useEffect(() => localStorage.setItem("solarTrackerRows", JSON.stringify(rows)), [rows]);
  useEffect(() => localStorage.setItem("solarTrackerSettings", JSON.stringify(settings)), [settings]);

  const calculatedRows = useMemo(() => {
    return rows.map((row, index) => {
      const harvest = Number(row.harvest) || 0;
      const energyRecorded = Number(row.energyRecorded) || 0;
      const prevEnergy = index > 0 ? Number(rows[index - 1].energyRecorded) || 0 : 0;
      const energyTotal = Math.max(0, round(energyRecorded - prevEnergy, 2));
      return {
        ...row,
        averageLoad: round(harvest / 24, 4),
        energyTotal,
        saving: round(energyTotal * settings.rate, 2),
        efficiencyPercent: round((harvest / (derivedPanelKw * 5)) * 100, 1),
      };
    });
  }, [rows, settings.rate, derivedPanelKw]);

  const latestSevenSolarRows = useMemo(() => {
    return calculatedRows.slice(-7).map((r, i) => ({
      name: shortDate(r.date) || `Day ${i + 1}`,
      harvest: Number(r.harvest) || 0,
      saving: Number(r.saving) || 0,
      efficiency: Number(r.efficiencyPercent) || 0,
    }));
  }, [calculatedRows]);

  const totals = useMemo(() => {
    const harvest = calculatedRows.reduce((sum, r) => sum + (Number(r.harvest) || 0), 0);
    const energyTotal = calculatedRows.reduce((sum, r) => sum + (Number(r.energyTotal) || 0), 0);
    const saving = calculatedRows.reduce((sum, r) => sum + (Number(r.saving) || 0), 0);
    const days = calculatedRows.filter((r) => Number(r.harvest) > 0 || Number(r.energyRecorded) > 0).length;
    return {
      harvest: round(harvest, 2),
      energyTotal: round(energyTotal, 2),
      saving: round(saving, 2),
      days,
      dailyAverage: days ? round(saving / days, 2) : 0,
      monthlyProjection: days ? round((saving / days) * 30, 2) : 0,
      avgHarvest: days ? round(harvest / days, 2) : 0,
    };
  }, [calculatedRows]);

  async function fetchWeather() {
    setLoadingWeather(true);
    setWeatherError("");
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${settings.latitude}&longitude=${settings.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunshine_duration&timezone=Asia%2FManila`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Weather API failed");
      const data = await res.json();
      const d = data.daily;
      const parsed = d.time.map((date, i) => {
        const sunshineHours = round((d.sunshine_duration?.[i] || 0) / 3600, 2);
        const rainChance = d.precipitation_probability_max?.[i] || 0;
        const effectivePSH = estimateEffectivePSH(sunshineHours, rainChance);
        const expectedHarvest = round(effectivePSH * derivedPanelKw * settings.efficiency, 2);
        return {
          date,
          weatherCode: d.weather_code?.[i],
          weather: weatherMap[d.weather_code?.[i]] || "Unknown",
          tempMax: d.temperature_2m_max?.[i],
          tempMin: d.temperature_2m_min?.[i],
          rain: rainChance,
          effectivePSH,
          uv: d.uv_index_max?.[i],
          sunshineHours,
          expectedHarvest,
          sunQuality: getSunQuality(effectivePSH),
        };
      });
      setForecast(parsed);
    } catch {
      setWeatherError("Unable to load Open-Meteo forecast. Check internet connection or browser permissions.");
    } finally {
      setLoadingWeather(false);
    }
  }

  useEffect(() => {
    fetchWeather();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.latitude, settings.longitude, derivedPanelKw, settings.efficiency]);

  function updateRow(index, key, value) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  }

  function addRow() {
    setRows((prev) => [...prev, { date: nowManilaStamp(), harvest: "", energyRecorded: "" }]);
  }

  function stampRow(index) {
    updateRow(index, "date", nowManilaStamp());
  }

  function saveSettings() {
  setSettings({
    ...draftSettings,
    inverterType: draftSettings.inverterType,
    inverterRatingKw: Number(draftSettings.inverterRatingKw),

    panelBrandModel: draftSettings.panelBrandModel,
    panelCount: Number(draftSettings.panelCount),
    panelWattage: Number(draftSettings.panelWattage),
    panelVmp: Number(draftSettings.panelVmp),
    panelImp: Number(draftSettings.panelImp),

    batteryBrandModel: draftSettings.batteryBrandModel,
    batteryVoltage: Number(draftSettings.batteryVoltage),
    batteryAh: Number(draftSettings.batteryAh),

    rate: Number(draftSettings.rate),

    panelKw: calculatePanelKw(draftSettings),

    efficiency: Number(draftSettings.efficiency),
    batteryKwh: calculateBatteryKwh(draftSettings),
    batterySoc: Number(draftSettings.batterySoc),
    plannedDayLoadKw: Number(draftSettings.plannedDayLoadKw),

    latitude: Number(draftSettings.latitude),
    longitude: Number(draftSettings.longitude),
  });

  setShowSettings(false);
}

  const todayForecast = forecast[0];
  const analysisSettings = { ...settings, panelKw: derivedPanelKw };
  const aiAnalysis = buildAiAnalysis(forecast, analysisSettings, totals);

 const loadPlanningRows = useMemo(() => {
  const usableBatteryKwh = settings.batteryKwh * 0.75; // 100% down to 25%
  const batteryNeededKwh = settings.batteryKwh * 0.75; // 25% to 100%

 const weatherFactor = todayForecast
  ? todayForecast.effectivePSH >= 4.5
    ? 1
    : todayForecast.effectivePSH >= 3.5
      ? 0.85
      : todayForecast.effectivePSH >= 2.2
        ? 0.65
        : 0.45
  : 1;

const practicalChargePowerKw = derivedPanelKw * settings.efficiency * weatherFactor;

  return buildLoadSteps().map(({ watts, kw }) => {
    const nightRuntime =
      kw === 0 ? "No load" : `${round(usableBatteryKwh / kw, 1)} hrs`;

const netChargePower = practicalChargePowerKw - kw;

    const chargeTime =
      netChargePower <= 0
        ? "Not charging"
        : `${round(batteryNeededKwh / netChargePower, 1)} hrs`;

    return {
      watts,
      kw,
      nightRuntime,
      chargeTime,
      netChargePower: netChargePower <= 0 ? 0 : round(netChargePower, 2),
    };
  });
}, [
  settings.batteryKwh,
  settings.efficiency,
  derivedPanelKw,
  todayForecast,
]);
function getSystemStatus() {
  const rain = todayForecast?.rain ?? 0;
  const psh = todayForecast?.effectivePSH ?? 0;

  if (rain >= 70 || psh < 2.2) {
    return {
      label: "CONSERVE BATTERY",
      message: "Weak solar charging expected. Avoid heavy loads if possible.",
      className: "statusBad",
    };
  }

  if (psh >= 3.5 && rain <= 40) {
    return {
      label: "OPTIMAL SOLAR DAY",
      message: "Good charging conditions. High-load usage is best during solar hours.",
      className: "statusGood",
    };
  }

  return {
    label: "MODERATE CONDITIONS",
    message: "Solar charging is available, but monitor battery and daytime loads.",
    className: "statusWarn",
  };
}

function getSolarMood() {
  const psh = todayForecast?.effectivePSH ?? 0;
  const rain = todayForecast?.rain ?? 0;

  if (psh >= 4.5 && rain <= 30) return "😎 Great solar charging weather today!";
  if (rain >= 70) return "☁️ Rainy condition detected. Better conserve battery.";
  if (psh < 2.2) return "⚠️ Weak solar day. Avoid unnecessary heavy loads.";
  return "🌤️ Moderate solar condition. Use loads wisely.";
}

function exportCSV() {
  const headers = [
    "Date & Time",
    "Solar Harvest kWh",
    "Average Load kW",
    "Energy Recorded kWh",
    "Energy Total kWh",
    "Solar Efficiency %",
    "Electricity Saving PHP",
  ];

  const csvRows = calculatedRows.map((row) => [
    row.date,
    row.harvest,
    row.averageLoad,
    row.energyRecorded,
    row.energyTotal,
    row.efficiencyPercent,
    row.saving,
  ]);

  const csvContent =
    [headers, ...csvRows]
      .map((row) => row.map((cell) => `"${cell}"`).join(","))
      .join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = "solar-tracker-log.csv";
  link.click();

  URL.revokeObjectURL(url);
}
const hourlySolarRows = useMemo(() => {
  return buildHourlySolarCurve(todayForecast, settings, derivedPanelKw);
}, [todayForecast, settings, derivedPanelKw]);

const weatherSeverityRows = forecast.slice(0, 7).map((day) => ({
  ...day,
  severity: getWeatherSeverity(day),
}));
const systemStatus = getSystemStatus();

const batteryCalcResult = useMemo(() => {
  const start = Math.min(100, Math.max(0, Number(batteryCalc.startPercent) || 0));
  const finish = Math.min(100, Math.max(0, Number(batteryCalc.finishPercent) || 0));
  const loadWatts = Math.max(0, Number(batteryCalc.loadWatts) || 0);
  const batteryAh = Math.max(0, Number(batteryCalc.batteryAh) || 0);
  const batteryVoltage = Math.max(0, Number(batteryCalc.batteryVoltage) || 0);

  const totalBatteryKwh = (batteryVoltage * batteryAh) / 1000;
  const percentDifference = Math.abs(start - finish);
  const usableEnergyKwh = totalBatteryKwh * (percentDifference / 100);
  const loadKw = loadWatts / 1000;
  const hours = loadKw > 0 ? usableEnergyKwh / loadKw : Infinity;

  return {
    start,
    finish,
    loadWatts,
    totalBatteryKwh: round(totalBatteryKwh, 2),
    usableEnergyKwh: round(usableEnergyKwh, 2),
    hours: Number.isFinite(hours) ? round(hours, 2) : Infinity,
    hhmm: Number.isFinite(hours)
      ? `${Math.floor(hours)} hr ${Math.round((hours % 1) * 60)} min`
      : "No load / infinite",
  };
}, [batteryCalc]);

const solarChargeCalcResult = useMemo(() => {
  const panelWattage = Math.max(0, Number(solarChargeCalc.panelWattage) || 0);
  const panelCount = Math.max(0, Number(solarChargeCalc.panelCount) || 0);
  const loadWhileChargingWatts = Math.max(0, Number(solarChargeCalc.loadWhileChargingWatts) || 0);
  const batteryAh = Math.max(0, Number(solarChargeCalc.batteryAh) || 0);
  const batteryVoltage = Math.max(0, Number(solarChargeCalc.batteryVoltage) || 0);
  const startPercent = Math.min(100, Math.max(0, Number(solarChargeCalc.startPercent) || 0));
  const targetPercent = Math.min(100, Math.max(0, Number(solarChargeCalc.targetPercent) || 0));
  const efficiency = Math.min(1, Math.max(0, Number(solarChargeCalc.efficiency) || 0));

  const totalPanelKw = (panelWattage * panelCount) / 1000;
  const realisticPanelKw = totalPanelKw * efficiency;
  const loadKw = loadWhileChargingWatts / 1000;
  const netChargingKw = Math.max(0, realisticPanelKw - loadKw);
  const batteryKwh = (batteryVoltage * batteryAh) / 1000;
  const percentDifference = Math.max(0, targetPercent - startPercent);
  const energyNeededKwh = batteryKwh * (percentDifference / 100);
  const hours = netChargingKw > 0 ? energyNeededKwh / netChargingKw : Infinity;

  return {
    totalPanelKw: round(totalPanelKw, 2),
    realisticPanelKw: round(realisticPanelKw, 2),
    netChargingKw: round(netChargingKw, 2),
    batteryKwh: round(batteryKwh, 2),
    energyNeededKwh: round(energyNeededKwh, 2),
    hours: Number.isFinite(hours) ? round(hours, 2) : Infinity,
    hhmm: Number.isFinite(hours)
      ? `${Math.floor(hours)} hr ${Math.round((hours % 1) * 60)} min`
      : "Not charging",
  };
}, [solarChargeCalc]);

const batteryCalcChartRows = useMemo(() => {
  const start = Math.min(100, Math.max(0, Number(batteryCalc.startPercent) || 0));
  const finish = Math.min(100, Math.max(0, Number(batteryCalc.finishPercent) || 0));
  const totalHours = Number.isFinite(batteryCalcResult.hours) ? batteryCalcResult.hours : 0;

  const points = [];
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const progress = i / steps;
    points.push({
      label: `${round(totalHours * progress, 1)}h`,
      hours: round(totalHours * progress, 2),
      soc: round(start + (finish - start) * progress, 1),
    });
  }
  return points;
}, [batteryCalc.startPercent, batteryCalc.finishPercent, batteryCalcResult.hours]);

const solarChargeChartRows = useMemo(() => {
  const start = Math.min(100, Math.max(0, Number(solarChargeCalc.startPercent) || 0));
  const target = Math.min(100, Math.max(0, Number(solarChargeCalc.targetPercent) || 0));
  const totalHours = Number.isFinite(solarChargeCalcResult.hours) ? solarChargeCalcResult.hours : 0;

  const points = [];
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const progress = i / steps;
    points.push({
      label: `${round(totalHours * progress, 1)}h`,
      hours: round(totalHours * progress, 2),
      soc: round(start + (target - start) * progress, 1),
    });
  }
  return points;
}, [solarChargeCalc.startPercent, solarChargeCalc.targetPercent, solarChargeCalcResult.hours]);

function updateSolarChargeCalc(key, value) {
  setSolarChargeCalc((prev) => ({ ...prev, [key]: value }));
}

function updateBatteryCalc(key, value) {
  setBatteryCalc((prev) => ({ ...prev, [key]: value }));
}

  return (
 <div className={`app theme-${theme}`}>
      <style>{css}</style>

      <header className="hero">
        <div className="heroTop">
          <div>
            <div className="badgeWrap">
  <div className="badge">
    <SunMedium size={20} />
    Solar Tracker + Open-Meteo Forecast
  </div>

  <div className="creatorTag">
    Created by Engr. Christian Ochea, ECT with Enhanced AI
  </div>
</div>
            <h1>{settings.setupName}</h1>
            <p>{settings.inverterType} • {settings.panelCount} × {settings.panelWattage}W panels = {derivedPanelKw}kW array • {settings.batteryBrandModel}</p>
            <p className="coords"><MapPin size={14} /> {settings.latitude}, {settings.longitude} • Asia/Manila</p>
          </div>
          <div className="heroButtons">
            <button className="btn light" onClick={() => { setDraftSettings(settings); setShowSettings(true); }}><Settings size={16} /> Edit Setup</button>
<button className="btn outline" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
  <Moon size={16} /> {theme === "dark" ? "Light Mode" : "Dark Mode"}
</button>

<button className="btn outline" onClick={() => setTheme(theme === "solar" ? "light" : "solar")}>
  <Palette size={16} /> Solar Theme
</button>
            <button className="btn light" onClick={fetchWeather}><RefreshCw size={16} /> {loadingWeather ? "Updating" : "Refresh"}</button>
          </div>
        </div>

        <div className="summaryGrid">
          <Summary label="Today" value={todayForecast?.weather || "Loading"} icon={<CloudSun />} />
          <Summary label="Expected" value={todayForecast ? `${todayForecast.expectedHarvest} kWh` : "--"} icon={<SunMedium />} />
          <Summary label="Rain" value={todayForecast ? `${todayForecast.rain}%` : "--"} icon={<CloudRain />} />
          <Summary label="UV" value={todayForecast ? round(todayForecast.uv, 1) : "--"} icon={<Sun />} />
          <Summary label="Total Harvest" value={`${totals.harvest} kWh`} icon={<Zap />} />
          <Summary label="Daily Avg" value={`${totals.avgHarvest} kWh`} icon={<SunMedium />} />
          <Summary label="Savings" value={`₱${totals.saving}`} icon={<PhilippinePeso />} />
          <Summary label="Avg Savings/Day" value={`₱${totals.dailyAverage}`} icon={<PhilippinePeso />} />
          <Summary label="30-Day" value={`₱${totals.monthlyProjection}`} icon={<BatteryCharging />} />
        </div>
      </header>

      <section className="aiCard">
<div className="aiLogo animatedSun">
  <div className="sunFace">
    ☀️
  </div>

  <div className="sunGlasses">
    😎
  </div>
</div>
        <div className="aiText">
          <h2>{aiAnalysis.title}</h2>
          <p className="aiMain">{aiAnalysis.message}</p>
          <ul>
            {aiAnalysis.bullets.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
        </div>
        <div className="aiGauge">
          <div className="gaugeCircle">{aiAnalysis.confidence}%</div>
          <span>Confidence</span>
        </div>
      </section>
<section className={`statusBanner ${systemStatus.className}`}>
  <div>
    <strong>{systemStatus.label}</strong>
    <p>{systemStatus.message}</p>
  </div>
  <Activity size={34} />
</section>

<section className="powerFlowCard">
  <h2>Live Solar Power Flow</h2>
  <p>{getSolarMood()}</p>

  <div className="flowDiagram">
    <div className="flowNode solarNode">☀️<span>PV Array</span><b>{derivedPanelKw} kW</b></div>
    <div className="flowLine"><span></span></div>
    <div className="flowNode inverterNode">⚡<span>Inverter</span><b>{settings.inverterRatingKw} kW</b></div>
    <div className="flowLine"><span></span></div>
    <div className="flowNode loadNode">🏠<span>Loads</span><b>{settings.plannedDayLoadKw} kW</b></div>
    <div className="batteryDrop">
      <div className="flowLine vertical"><span></span></div>
      <div className="flowNode batteryNode">🔋<span>Battery</span><b>{settings.batterySoc}% SOC</b></div>
    </div>
  </div>
</section>

<section className="solarGaugeCard">
  <h2>Solar Strength Gauge</h2>
  <p>Based on today’s effective peak sun hours.</p>

  <div className="solarGauge">
    <div className="gaugeBar">
      <div
        className="gaugeFill"
        style={{ width: `${Math.min(100, ((todayForecast?.effectivePSH || 0) / 5.5) * 100)}%` }}
      ></div>
    </div>
    <strong>{todayForecast?.sunQuality || "Loading"}</strong>
    <span>{todayForecast?.effectivePSH || "--"} effective PSH</span>
  </div>
</section>
<section className="card">
  <div className="sectionHeader">
    <div>
      <h2>Hourly Solar Curve</h2>
      <p>Estimated hourly PV output based on today’s forecast harvest.</p>
    </div>
  </div>

  <div className="chartBox">
    <SimpleChart
      data={hourlySolarRows}
      xKey="hour"
      height={260}
      series={[{ key: "pvKw", label: "Estimated PV kW", color: "#f59e0b", type: "area" }]}
    />
  </div>
</section>


<section className="card">
  <div className="sectionHeader">
    <div>
      <h2>Weather Severity Forecast</h2>
      <p>Solar usability rating based on rain chance and effective PSH.</p>
    </div>
  </div>

  <div className="severityGrid">
    {weatherSeverityRows.map((day) => (
      <div className={`severityCard ${day.severity.className}`} key={day.date}>
        <strong>{shortDate(day.date)}</strong>
        <span>{day.severity.label}</span>
        <small>{day.severity.message}</small>
        <p>PSH: {day.effectivePSH}h • Rain: {day.rain}%</p>
      </div>
    ))}
  </div>
</section>
      {showSettings && (
        <section className="card settingsCard">
          <div className="sectionHeader">
            <div>
              <h2>Setup Settings</h2>
              <p>Change system name, details, tariff, location, and solar calculation parameters.</p>
            </div>
            <button className="btn primary" onClick={saveSettings}><Save size={16} /> Save Setup</button>
          </div>
          <div className="settingsGrid">
            <Field label="Setup Name" value={draftSettings.setupName} onChange={(v) => setDraftSettings({ ...draftSettings, setupName: v })} />
            <Field label="Setup Details" value={draftSettings.setupDetails} onChange={(v) => setDraftSettings({ ...draftSettings, setupDetails: v })} />
            <Field label="Inverter Type/Model" value={draftSettings.inverterType} onChange={(v) => setDraftSettings({ ...draftSettings, inverterType: v })} />
            <Field label="Inverter Rating kW" type="number" value={draftSettings.inverterRatingKw} onChange={(v) => setDraftSettings({ ...draftSettings, inverterRatingKw: v })} />
            <Field label="Panel Brand/Model" value={draftSettings.panelBrandModel} onChange={(v) => setDraftSettings({ ...draftSettings, panelBrandModel: v })} />
            <Field label="Panel Count" type="number" value={draftSettings.panelCount} onChange={(v) => setDraftSettings({ ...draftSettings, panelCount: v })} />
            <Field label="Panel Wattage" type="number" value={draftSettings.panelWattage} onChange={(v) => setDraftSettings({ ...draftSettings, panelWattage: v })} />
            <Field label="Panel Vmp" type="number" value={draftSettings.panelVmp} onChange={(v) => setDraftSettings({ ...draftSettings, panelVmp: v })} />
            <Field label="Panel Imp" type="number" value={draftSettings.panelImp} onChange={(v) => setDraftSettings({ ...draftSettings, panelImp: v })} />
            <Field label="Battery Brand/Model" value={draftSettings.batteryBrandModel} onChange={(v) => setDraftSettings({ ...draftSettings, batteryBrandModel: v })} />
            <Field label="Battery Voltage" type="number" value={draftSettings.batteryVoltage} onChange={(v) => setDraftSettings({ ...draftSettings, batteryVoltage: v })} />
            <Field label="Battery Ah" type="number" value={draftSettings.batteryAh} onChange={(v) => setDraftSettings({ ...draftSettings, batteryAh: v })} />
            <Field label="PHP/kWh" type="number" value={draftSettings.rate} onChange={(v) => setDraftSettings({ ...draftSettings, rate: v })} />
            <div className="field calculatedField"><span>Panel kW Auto</span><strong>{calculatePanelKw(draftSettings)} kW</strong><small>Panel Count × Panel Wattage ÷ 1000</small></div>
            <Field label="Efficiency" type="number" step="0.01" value={draftSettings.efficiency} onChange={(v) => setDraftSettings({ ...draftSettings, efficiency: v })} />
           <div className="field calculatedField">
  <span>Battery kWh Auto</span>
  <strong>{calculateBatteryKwh(draftSettings)} kWh</strong>
  <small>Battery Voltage × Battery Ah ÷ 1000</small>
</div>
            <Field label="Battery SOC %" type="number" value={draftSettings.batterySoc} onChange={(v) => setDraftSettings({ ...draftSettings, batterySoc: v })} />
            <Field label="Planned Day Load kW" type="number" step="0.1" value={draftSettings.plannedDayLoadKw} onChange={(v) => setDraftSettings({ ...draftSettings, plannedDayLoadKw: v })} />
            <Field label="Latitude" type="number" value={draftSettings.latitude} onChange={(v) => setDraftSettings({ ...draftSettings, latitude: v })} />
            <Field label="Longitude" type="number" value={draftSettings.longitude} onChange={(v) => setDraftSettings({ ...draftSettings, longitude: v })} />
          </div>
        </section>
      )}

      <section className="setupInfoCard">
        <div className="setupInfoHeader">
          <div>
            <h2>System Setup</h2>
            <p>{settings.setupDetails}</p>
          </div>
          <button className="btn outline" onClick={() => { setDraftSettings(settings); setShowSettings(true); }}><Settings size={16} /> Edit Setup Details</button>
        </div>
        <div className="setupInfoGrid">
          <InfoBox label="Inverter" value={settings.inverterType} sub={`${settings.inverterRatingKw} kW rating`} />
          <InfoBox label="Solar Panels" value={`${settings.panelCount} × ${settings.panelWattage}W`} sub={`${settings.panelBrandModel}`} />
          <InfoBox label="PV Electrical" value={`${derivedPanelKw} kW array`} sub={`Vmp ${settings.panelVmp}V • Imp ${settings.panelImp}A`} />
          <InfoBox label="Battery" value={settings.batteryBrandModel} sub={`${settings.batteryVoltage}V • ${settings.batteryAh}Ah • ${settings.batteryKwh}kWh`} />
          <InfoBox label="Calculation" value={`${settings.efficiency * 100}% efficiency`} sub={`₱${settings.rate}/kWh • Load plan ${settings.plannedDayLoadKw}kW`} />
          <InfoBox label="Location" value={`${settings.latitude}, ${settings.longitude}`} sub="Asia/Manila • Open-Meteo forecast" />
        </div>
      </section>

      <section className="metricRow">
        <Metric label="Total Solar Harvest" value={`${totals.harvest} kWh`} icon={<SunMedium />} tone="orange" />
        <Metric label="Average Daily Harvest" value={`${totals.avgHarvest} kWh`} icon={<Zap />} tone="blue" />
        <Metric label="Total Savings" value={`₱${totals.saving}`} icon={<PhilippinePeso />} tone="green" />
        <Metric label="Average Daily Savings" value={`₱${totals.dailyAverage}`} icon={<PhilippinePeso />} tone="green" />
        <Metric label="30-Day Projection" value={`₱${totals.monthlyProjection}`} icon={<BatteryCharging />} tone="purple" />
      </section>

      <section className="chartsGrid">
        <ChartCard title="Solar Harvest Trend" subtitle="Latest 7 days actual kWh production">
          <div className="chartBox">
            <SimpleChart
              data={latestSevenSolarRows}
              xKey="name"
              height={260}
              series={[{ key: "harvest", label: "Harvest kWh", color: "#f59e0b", type: "bar" }]}
            />
          </div>
        </ChartCard>

        <ChartCard title="Savings Trend" subtitle="Daily peso savings">
          <div className="chartBox">
            <SimpleChart
              data={calculatedRows.map((r, i) => ({ name: shortDate(r.date) || `Day ${i + 1}`, savings: Number(r.saving) || 0 }))}
              xKey="name"
              height={260}
              series={[{ key: "savings", label: "₱ Savings", color: "#22c55e", type: "bar" }]}
            />
          </div>
        </ChartCard>

        <ChartCard title="Forecast Harvest + Rain" subtitle="Expected kWh vs rain chance">
          <div className="chartBox">
            <SimpleChart
              data={forecast.map((r) => ({ name: shortDate(r.date), expected: r.expectedHarvest, rain: r.rain }))}
              xKey="name"
              height={260}
              series={[
                { key: "expected", label: "Expected kWh", color: "#0ea5e9", type: "line" },
                { key: "rain", label: "Rain %", color: "#6366f1", type: "line" },
              ]}
            />
          </div>
        </ChartCard>
      </section>


      <section className="card toolTabsCard">
        <div className="sectionHeader">
          <div>
            <h2>Battery Calculator Tools</h2>
            <p>Estimate battery remaining time from one SOC level to another using your selected load.</p>
          </div>
        </div>

        <div className="tabButtons">
          <button
            className={`tabButton ${activeToolTab === "batteryTime" ? "active" : ""}`}
            onClick={() => setActiveToolTab("batteryTime")}
          >
            Battery Remaining Time
          </button>
          <button
            className={`tabButton ${activeToolTab === "solarCharge" ? "active" : ""}`}
            onClick={() => setActiveToolTab("solarCharge")}
          >
            Solar Charging Time
          </button>
        </div>

        {activeToolTab === "batteryTime" && (
          <div className="batteryCalcGrid">
            <div className="batteryCalcInputs">
              <Field
                label="Starting Battery %"
                type="number"
                value={batteryCalc.startPercent}
                onChange={(v) => updateBatteryCalc("startPercent", v)}
              />
              <Field
                label="Finish Battery %"
                type="number"
                value={batteryCalc.finishPercent}
                onChange={(v) => updateBatteryCalc("finishPercent", v)}
              />
              <Field
                label="Load Watts"
                type="number"
                value={batteryCalc.loadWatts}
                onChange={(v) => updateBatteryCalc("loadWatts", v)}
              />
              <Field
                label="Battery Capacity Ah"
                type="number"
                value={batteryCalc.batteryAh}
                onChange={(v) => updateBatteryCalc("batteryAh", v)}
              />
              <Field
                label="Battery Voltage"
                type="number"
                value={batteryCalc.batteryVoltage}
                onChange={(v) => updateBatteryCalc("batteryVoltage", v)}
              />
            </div>

            <div className="batteryCalcResult">
              <h3>Estimated Remaining Time</h3>
              <strong>{batteryCalcResult.hhmm}</strong>
              <p>
                Battery energy from {batteryCalcResult.start}% to {batteryCalcResult.finish}%:
                <b> {batteryCalcResult.usableEnergyKwh} kWh</b>
              </p>
              <p>
                Total battery capacity:
                <b> {batteryCalcResult.totalBatteryKwh} kWh</b>
              </p>
              <p>
                Load:
                <b> {batteryCalcResult.loadWatts} W</b>
              </p>
              <small>
                Formula: Battery kWh × SOC difference ÷ Load kW. This is an estimate and does not include inverter losses unless you reduce usable capacity manually.
              </small>
            </div>

            <div className="calculatorChartCard">
              <h3>Battery SOC Over Time</h3>
              <div className="chartBox smallChartBox">
                <SimpleChart
                  data={batteryCalcChartRows}
                  xKey="label"
                  yMax={100}
                  height={230}
                  series={[{ key: "soc", label: "Battery SOC %", color: "#f97316", type: "line" }]}
                />
              </div>
            </div>
          </div>
        )}

        {activeToolTab === "solarCharge" && (
          <div className="batteryCalcGrid">
            <div className="batteryCalcInputs solarChargeInputs">
              <Field
                label="Solar Panel Wattage"
                type="number"
                value={solarChargeCalc.panelWattage}
                onChange={(v) => updateSolarChargeCalc("panelWattage", v)}
              />
              <Field
                label="Number of Panels"
                type="number"
                value={solarChargeCalc.panelCount}
                onChange={(v) => updateSolarChargeCalc("panelCount", v)}
              />
              <Field
                label="Load While Charging (W)"
                type="number"
                value={solarChargeCalc.loadWhileChargingWatts}
                onChange={(v) => updateSolarChargeCalc("loadWhileChargingWatts", v)}
              />
              <Field
                label="Battery Capacity Ah"
                type="number"
                value={solarChargeCalc.batteryAh}
                onChange={(v) => updateSolarChargeCalc("batteryAh", v)}
              />
              <Field
                label="Battery Voltage"
                type="number"
                value={solarChargeCalc.batteryVoltage}
                onChange={(v) => updateSolarChargeCalc("batteryVoltage", v)}
              />
              <Field
                label="Starting Battery %"
                type="number"
                value={solarChargeCalc.startPercent}
                onChange={(v) => updateSolarChargeCalc("startPercent", v)}
              />
              <Field
                label="Target Charging %"
                type="number"
                value={solarChargeCalc.targetPercent}
                onChange={(v) => updateSolarChargeCalc("targetPercent", v)}
              />
              <Field
                label="Charging Efficiency"
                type="number"
                step="0.01"
                value={solarChargeCalc.efficiency}
                onChange={(v) => updateSolarChargeCalc("efficiency", v)}
              />
            </div>

            <div className="batteryCalcResult">
              <h3>Estimated Solar Charging Time</h3>
              <strong>{solarChargeCalcResult.hhmm}</strong>
              <p>
                Energy needed:
                <b> {solarChargeCalcResult.energyNeededKwh} kWh</b>
              </p>
              <p>
                Panel array:
                <b> {solarChargeCalcResult.totalPanelKw} kW</b>
              </p>
              <p>
                Realistic charge power before load:
                <b> {solarChargeCalcResult.realisticPanelKw} kW</b>
              </p>
              <p>
                Net charging power after load:
                <b> {solarChargeCalcResult.netChargingKw} kW</b>
              </p>
              <small>
                Formula: Battery kWh × SOC difference ÷ (panel kW × efficiency − load kW). If load is equal or higher than solar charging power, result becomes Not charging.
              </small>
            </div>

            <div className="calculatorChartCard">
              <h3>Charging SOC Over Time</h3>
              <div className="chartBox smallChartBox">
                <SimpleChart
                  data={solarChargeChartRows}
                  xKey="label"
                  yMax={100}
                  height={230}
                  series={[{ key: "soc", label: "Battery SOC %", color: "#22c55e", type: "area" }]}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="sectionHeader">
          <div><h2>Daily Solar Log</h2><p>Input white cells. Colored columns calculate automatically.</p></div>
<button className="btn sky" onClick={exportCSV}>
  <Download size={16} /> Export CSV
</button>
          <div className="buttonGroup">
            <button className="btn primary" onClick={addRow}><Plus size={16} /> Add Row + Current Date/Time</button>
            <button className="btn dark" onClick={() => setRows((prev) => prev.slice(0, -1))}><Trash2 size={16} /> Delete Last</button>
            <button className="btn outline" onClick={() => setRows(defaultRows)}>Reset Demo</button>
          </div>
        </div>

        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>Date & Time Recorded</th>
                <th>Solar Harvest (kWh)</th>
                <th className="yellow">Average Load (kW)</th>
                <th>Energy Recorded (kWh)</th>
                <th className="blue">Energy Total (kWh)</th>
                <th className="green">Solar Efficiency</th>
                <th className="red">Electricity Saving</th>
              </tr>
            </thead>
            <tbody>
              {calculatedRows.map((row, index) => (
                <tr key={index}>
                  <td className="dateCell">
                    <input value={row.date} onChange={(e) => updateRow(index, "date", e.target.value)} />
                    <button className="miniBtn" onClick={() => stampRow(index)} title="Set current date/time"><Clock size={14} /></button>
                  </td>
                  <td><input type="number" value={row.harvest} onChange={(e) => updateRow(index, "harvest", e.target.value)} /></td>
                  <td className="yellow calc">{row.averageLoad}</td>
                  <td><input type="number" value={row.energyRecorded} onChange={(e) => updateRow(index, "energyRecorded", e.target.value)} /></td>
                  <td className="blue calc">{row.energyTotal}</td>
                  <td className="green calc">{row.efficiencyPercent}%</td>
                  <td className="red calc">₱{row.saving}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
  <tr>
    <td>TOTAL</td>
    <td>{totals.harvest} kWh</td>
    <td>{round(totals.harvest / 24, 4)} kW</td>
    <td>—</td>
    <td>{totals.energyTotal} kWh</td>
    <td>—</td>
    <td>₱{totals.saving}</td>
  </tr>
</tfoot>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="sectionHeader">
          <div><h2>Open-Meteo Solar Forecast</h2><p>Expected harvest = Effective Peak Sun Hours × Panel kW × Efficiency</p></div>
          <button className="btn sky" onClick={fetchWeather}><RefreshCw size={16} /> Refresh Forecast</button>
        </div>
        {weatherError && <div className="error">{weatherError}</div>}
        <div className="locationLine"><MapPin size={15} /> Forecast location: {settings.latitude}, {settings.longitude} • Timezone: Asia/Manila</div>
        <div className="forecastStrip">
          {forecast.map((day) => {
            const style = getWeatherStyle(day.weatherCode);
            return (
              <div className="forecastCard" key={day.date}>
                <div className={`forecastTop ${style.className}`}>
                  <div><strong>{shortDate(day.date)}</strong><span>{day.weather}</span></div>
                  <div className="weatherIcon">{style.icon}</div>
                </div>
                <div className="forecastBody">
                  <div className="pill rainPill">Rain <b>{day.rain}%</b></div>
                  <div className="pill uvPill">UV <b>{round(day.uv, 1)}</b></div>
                  <div className="pill sunPill">PSH <b>{day.effectivePSH}h</b></div>
                  <div className="pill tempPill">Temp <b>{day.tempMin}–{day.tempMax}°C</b></div>
                  <div className="harvestBox"><small>Expected Harvest</small><strong>{day.expectedHarvest} kWh</strong><span>{day.sunQuality}</span></div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="card planningCard">
        <div className="sectionHeader">
        </div>
<div className="planningGrid">
  <div className="planningColumn">
    <div className="subPlanningHeader">
      <h2>Battery Usage Time</h2>
      <p>Night runtime uses 75% usable battery reserve.</p>
    </div>

    <h3>Night Usage: Battery Runtime per Load</h3>

    <div className="miniTableWrap">
      <table className="miniTable">
        <thead>
          <tr><th>Load</th><th>Runtime</th></tr>
        </thead>
        <tbody>
          {loadPlanningRows.map((row) => (
            <tr key={`night-${row.watts}`}>
              <td>{row.watts} W</td>
              <td>{row.nightRuntime}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>

  <div className="planningColumn">
    <div className="subPlanningHeader">
      <h2>Battery Charging Time</h2>
      <p>Day charge time estimates charging from 25% to 100% using realistic PV charge power.</p>
    </div>

    <h3>Day Usage: Battery Charge Time per Load</h3>

    <div className="miniTableWrap">
      <table className="miniTable">
        <thead>
          <tr><th>Load</th><th>Net Charge Power</th><th>25% → 100%</th></tr>
        </thead>
        <tbody>
          {loadPlanningRows.map((row) => (
            <tr key={`day-${row.watts}`}>
              <td>{row.watts} W</td>
              <td>{row.netChargePower} kW</td>
              <td>{row.chargeTime}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
</div>
      </section>

    </div>
  );
}

function Summary({ label, value, icon }) {
  return <div className="summary"><div className="summaryIcon">{icon}</div><div><span>{label}</span><strong>{value}</strong></div></div>;
}

function InfoBox({ label, value, sub }) {
  return <div className="infoBox"><span>{label}</span><strong>{value}</strong><small>{sub}</small></div>;
}

function Metric({ label, value, icon, tone }) {
  return <div className="metric"><div className={`metricIcon ${tone}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong></div></div>;
}

function ChartCard({ title, subtitle, children }) {
  return <div className="card chartCard"><h2>{title}</h2><p>{subtitle}</p>{children}</div>;
}

function Field({ label, value, onChange, type = "text", step }) {
  return <label className="field"><span>{label}</span><input type={type} step={step} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

function SimpleChart({ data = [], xKey = "name", series = [], yMax = null, height = 260 }) {
  const safeData = Array.isArray(data) ? data : [];
  const width = 900;
  const pad = { top: 18, right: 24, bottom: 54, left: 54 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const values = [];

  safeData.forEach((row) => {
    series.forEach((s) => values.push(Number(row[s.key]) || 0));
  });

  const maxValue = yMax ?? Math.max(1, Math.ceil(Math.max(...values, 1) * 1.2));
  const yScale = (value) => pad.top + chartH - ((Number(value) || 0) / maxValue) * chartH;
  const xScale = (index) => {
    if (safeData.length <= 1) return pad.left + chartW / 2;
    return pad.left + (index / (safeData.length - 1)) * chartW;
  };

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="simpleChartWrap">
      <svg className="simpleChartSvg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img">
        <rect x="0" y="0" width={width} height={height} rx="14" fill="#ffffff" />

        {gridTicks.map((tick) => {
          const y = pad.top + chartH - tick * chartH;
          const value = round(maxValue * tick, 1);
          return (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#dbe3ee" strokeDasharray="5 5" />
              <text x={pad.left - 10} y={y + 4} textAnchor="end" fontSize="12" fill="#64748b">{value}</text>
            </g>
          );
        })}

        <line x1={pad.left} x2={pad.left} y1={pad.top} y2={pad.top + chartH} stroke="#94a3b8" />
        <line x1={pad.left} x2={width - pad.right} y1={pad.top + chartH} y2={pad.top + chartH} stroke="#94a3b8" />

        {series.map((serie, sIndex) => {
          const color = serie.color || "#0ea5e9";
          if (serie.type === "bar") {
            const barGap = 8;
            const slot = chartW / Math.max(1, safeData.length);
            const barW = Math.max(12, Math.min(44, slot * 0.52));
            return (
              <g key={serie.key}>
                {safeData.map((row, i) => {
                  const value = Number(row[serie.key]) || 0;
                  const x = pad.left + i * slot + slot / 2 - barW / 2;
                  const y = yScale(value);
                  const h = pad.top + chartH - y;
                  return (
                    <rect
                      key={`${serie.key}-${i}`}
                      x={x + sIndex * barGap}
                      y={y}
                      width={barW}
                      height={Math.max(1, h)}
                      rx="8"
                      fill={color}
                      opacity="0.92"
                    >
                      <title>{`${row[xKey]}: ${value}`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          }

          const points = safeData.map((row, i) => `${xScale(i)},${yScale(row[serie.key])}`).join(" ");
          const areaPoints = `${pad.left},${pad.top + chartH} ${points} ${xScale(Math.max(0, safeData.length - 1))},${pad.top + chartH}`;
          return (
            <g key={serie.key}>
              {serie.type === "area" && safeData.length > 0 && (
                <polygon points={areaPoints} fill={color} opacity="0.18" />
              )}
              <polyline points={points} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
              {safeData.map((row, i) => (
                <circle key={`${serie.key}-dot-${i}`} cx={xScale(i)} cy={yScale(row[serie.key])} r="6" fill="#ffffff" stroke={color} strokeWidth="4">
                  <title>{`${row[xKey]}: ${row[serie.key]}`}</title>
                </circle>
              ))}
            </g>
          );
        })}

        {safeData.map((row, i) => {
          const show = safeData.length <= 8 || i % Math.ceil(safeData.length / 6) === 0;
          if (!show) return null;
          return (
            <text
              key={`x-${i}`}
              x={xScale(i)}
              y={height - 24}
              textAnchor="middle"
              fontSize="12"
              fill="#475569"
            >
              {String(row[xKey]).slice(0, 10)}
            </text>
          );
        })}
      </svg>
      <div className="simpleLegend">
        {series.map((s) => (
          <span key={s.key}><i style={{ background: s.color }} />{s.label || s.key}</span>
        ))}
      </div>
    </div>
  );
}

const css = `
.simpleChartWrap{width:100%;height:100%;min-height:inherit;display:flex;flex-direction:column}.simpleChartSvg{width:100%;height:calc(100% - 24px);min-height:210px;display:block;background:#fff;border-radius:12px}.simpleLegend{display:flex;gap:14px;flex-wrap:wrap;align-items:center;justify-content:center;margin-top:6px;font-size:12px;font-weight:900;color:#475569}.simpleLegend span{display:inline-flex;align-items:center;gap:6px}.simpleLegend i{width:12px;height:12px;border-radius:999px;display:inline-block}.simpleChartSvg text{font-family:Inter,Segoe UI,Arial,sans-serif}.simpleChartSvg polyline,.simpleChartSvg polygon,.simpleChartSvg rect,.simpleChartSvg circle{vector-effect:non-scaling-stroke}
*{box-sizing:border-box}body{margin:0;font-family:Inter,Segoe UI,Arial,sans-serif;background:linear-gradient(180deg,#f8fbff,#ffffff 45%,#f6fbff);color:#111827}.app{min-height:100vh;padding:16px;max-width:1600px;margin:auto}.hero{position:relative;overflow:hidden;border-radius:0 0 28px 28px;padding:18px 20px 22px;background:linear-gradient(180deg,#ffffff,#fffaf0);color:#111827;border:1px solid #e5e7eb;box-shadow:0 8px 24px rgba(15,23,42,.08)}.hero:before{content:"";position:absolute;right:-90px;top:-90px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,#fed7aa,transparent 65%);opacity:.65}.heroTop{position:relative;display:flex;gap:18px;justify-content:space-between;align-items:flex-start}.hero h1{font-size:34px;line-height:1;margin:8px 0 8px;font-weight:1000;color:#0f172a}.hero p{margin:4px 0;color:#475569}.coords{display:flex;align-items:center;gap:6px;font-size:13px;color:#64748b}.badge{display:inline-flex;gap:8px;align-items:center;padding:8px 13px;border-radius:14px;background:#fff7ed;color:#ea580c;border:1px solid #fed7aa;font-weight:900;font-size:13px}.heroButtons,.buttonGroup{display:flex;gap:10px;flex-wrap:wrap}.btn{border:0;border-radius:10px;padding:10px 14px;font-weight:900;display:inline-flex;align-items:center;gap:8px;cursor:pointer;box-shadow:0 6px 14px rgba(15,23,42,.1);transition:.15s}.btn:hover{transform:translateY(-1px)}.btn.light{background:#ff7a00;color:white}.btn.primary{background:#ff7a00;color:white}.btn.dark{background:#1e293b;color:white}.btn.outline{background:white;color:#334155;border:1px solid #cbd5e1;box-shadow:none}.btn.sky{background:#0ea5e9;color:white}.summaryGrid{position:relative;margin-top:18px;display:grid;grid-template-columns:repeat(9,minmax(125px,1fr));gap:10px}.summary{min-width:0;display:flex;align-items:center;gap:12px;padding:14px;border-radius:14px;background:#ffffff;border:1px solid #e5e7eb;box-shadow:0 10px 22px rgba(15,23,42,.06)}.summary:nth-child(1){background:linear-gradient(135deg,#fff7ed,#ffffff);border-color:#fed7aa}.summary:nth-child(2){background:linear-gradient(135deg,#eff6ff,#ffffff);border-color:#bfdbfe}.summary:nth-child(3){background:linear-gradient(135deg,#eff6ff,#ffffff);border-color:#bfdbfe}.summary:nth-child(4){background:linear-gradient(135deg,#faf5ff,#ffffff);border-color:#ddd6fe}.summary:nth-child(5){background:linear-gradient(135deg,#fff7ed,#ffffff);border-color:#fed7aa}.summary:nth-child(6){background:linear-gradient(135deg,#f0fdf4,#ffffff);border-color:#bbf7d0}.summary:nth-child(7){background:linear-gradient(135deg,#ecfdf5,#ffffff);border-color:#a7f3d0}.summary:nth-child(8){background:linear-gradient(135deg,#f0f9ff,#ffffff);border-color:#bae6fd}.summaryIcon{width:44px;height:44px;display:grid;place-items:center;border-radius:50%;background:#fff7ed;color:#ff7a00;flex:0 0 auto;border:1px solid #fed7aa}.summary svg{width:24px;height:24px}.summary span,.metric span{display:block;font-size:11px;font-weight:900;letter-spacing:.03em;color:#475569}.summary strong{display:block;font-size:18px;line-height:1.15;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.setupInfoCard{margin:16px 0;padding:18px;border-radius:14px;background:#ffffff;border:1px solid #e5e7eb;box-shadow:0 8px 22px rgba(15,23,42,.06)}.setupInfoHeader{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:14px}.setupInfoHeader h2{margin:0;font-size:18px;font-weight:1000;color:#0038b8;text-transform:uppercase}.setupInfoHeader p{margin:3px 0 0;color:#64748b;font-size:13px}.setupInfoGrid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.infoBox{padding:14px;border-radius:12px;background:linear-gradient(135deg,#f8fafc,#ffffff);border:1px solid #e2e8f0}.infoBox span{display:block;font-size:11px;font-weight:1000;text-transform:uppercase;color:#64748b;margin-bottom:5px}.infoBox strong{display:block;font-size:16px;font-weight:1000;color:#0f172a;line-height:1.25}.infoBox small{display:block;margin-top:5px;color:#64748b;font-weight:700;line-height:1.35}
.aiCard{display:grid;grid-template-columns:auto 1fr auto;gap:22px;align-items:center;margin:16px 0;padding:22px;border-radius:18px;background:linear-gradient(100deg,#f3e8ff 0%,#eff6ff 45%,#f0fdf4 100%);border:1px solid #dbeafe;box-shadow:0 10px 28px rgba(15,23,42,.08)}.aiLogo{width:100px;height:100px;border-radius:24px;display:grid;place-items:center;background:linear-gradient(135deg,#c4b5fd,#93c5fd);color:white;font-size:34px;font-weight:1000;box-shadow:0 12px 24px rgba(99,102,241,.22)}.aiText h2{margin:0 0 8px;font-size:22px;font-weight:1000;color:#6d28d9;text-transform:uppercase}.aiMain{margin:0 0 8px;font-size:20px;font-weight:800;color:#111827}.aiText ul{margin:0;padding-left:20px;color:#334155;line-height:1.6}.aiText li{font-size:15px;font-weight:650}.aiGauge{text-align:center}.gaugeCircle{width:112px;height:112px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(#84cc16 0deg,#f59e0b 325deg,#e2e8f0 325deg);font-size:30px;font-weight:1000;color:#3f6212;box-shadow:inset 0 0 0 13px white}.aiGauge span{display:block;margin-top:8px;font-size:12px;font-weight:900;color:#64748b}.metricRow{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:16px 0}.metric,.card{background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;box-shadow:0 8px 22px rgba(15,23,42,.06)}.metric{padding:16px;display:flex;align-items:center;gap:14px}.metricIcon{width:58px;height:58px;border-radius:50%;display:grid;place-items:center;color:white;flex:0 0 auto;box-shadow:0 7px 16px rgba(15,23,42,.16)}.metricIcon svg{width:30px;height:30px}.orange{background:linear-gradient(135deg,#fbbf24,#fb923c)}.blue{background:linear-gradient(135deg,#60a5fa,#0ea5e9)}.green{background:linear-gradient(135deg,#22c55e,#16a34a)}.purple{background:linear-gradient(135deg,#38bdf8,#3b82f6)}.metric strong{font-size:24px;line-height:1;color:#0f172a}.card{padding:16px;margin:16px 0}.sectionHeader{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px}.sectionHeader h2,.chartCard h2{margin:0;font-size:18px;font-weight:1000;color:#0038b8;text-transform:uppercase}.sectionHeader p,.chartCard p{margin:3px 0 0;color:#64748b;font-size:13px}.settingsGrid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.field span{display:block;margin-bottom:5px;font-size:11px;font-weight:900;text-transform:uppercase;color:#64748b}.field input,input{width:100%;border:1px solid #d6dee8;border-radius:8px;padding:10px 11px;font-size:14px;outline:none;background:white}.calculatedField{padding:10px 11px;border:1px solid #d6dee8;border-radius:8px;background:#fff7ed}.calculatedField strong{display:block;font-size:17px;color:#c2410c}.calculatedField small{display:block;margin-top:3px;color:#64748b;font-weight:700}.planningGrid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.planningGrid h3{margin:0 0 10px;color:#0f172a;font-size:16px;font-weight:1000}.miniTableWrap{overflow:auto;border:1px solid #dbe3ee;border-radius:12px}.miniTable{min-width:0;width:100%;font-size:13px}.miniTable th{background:#f8fafc;color:#0f172a}.miniTable td,.miniTable th{padding:9px 10px}.miniTable tbody tr:nth-child(even){background:#f8fafc}.field input:focus,input:focus{border-color:#ff7a00;box-shadow:0 0 0 3px rgba(255,122,0,.18)}.chartsGrid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.chartCard{margin:0;min-height:305px}.tableWrap{overflow:auto;border-radius:12px;border:1px solid #dbe3ee}table{border-collapse:collapse;width:100%;min-width:1080px;background:white}th{background:#f8fafc;color:#111827;padding:12px;border:1px solid #e2e8f0;text-align:left;font-size:13px;font-weight:1000}td{border:1px solid #e2e8f0;padding:8px;font-size:13px}td input{padding:8px}.calc{text-align:center;font-weight:900}.yellow{background:#fff3b0!important;color:#1f2937!important}.blue{background:#bfdbfe!important;color:#1e3a8a!important}.green{background:#bbf7d0!important;color:#14532d!important}.red{background:#fecaca!important;color:#7f1d1d!important}tfoot td{
  background:linear-gradient(135deg,#dcfce7,#bbf7d0);
  font-weight:1000;
  font-size:20px;
  text-transform:uppercase;
  letter-spacing:.05em;
  color:#052e16;
  padding:16px 12px;
  border-top:3px solid #22c55e;
}.dateCell{display:flex;gap:6px;align-items:center;min-width:240px}.miniBtn{border:0;background:#ff7a00;color:white;border-radius:8px;width:36px;height:36px;display:grid;place-items:center;cursor:pointer;flex:0 0 auto}.locationLine{display:flex;align-items:center;gap:7px;background:#f0f9ff;border-radius:12px;padding:10px 12px;color:#075985;font-size:13px;font-weight:800;margin-bottom:14px;border:1px solid #bae6fd}.error{padding:10px 12px;border-radius:12px;background:#fee2e2;color:#991b1b;margin-bottom:12px}.forecastStrip{display:flex;gap:12px;overflow-x:auto;padding-bottom:8px}.forecastCard{min-width:210px;border-radius:12px;background:white;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 8px 18px rgba(15,23,42,.06)}.forecastTop{display:flex;justify-content:space-between;align-items:flex-start;padding:14px;color:#111827;min-height:92px}.forecastTop strong{display:block;font-size:15px}.forecastTop span{display:block;font-size:15px;font-weight:900;margin-top:4px}.weatherIcon{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.6);display:grid;place-items:center}.weatherIcon svg{width:30px;height:30px}.sunny{background:linear-gradient(135deg,#fff7ed,#fed7aa)}.sunny .weatherIcon{color:#f97316}.cloudy{background:linear-gradient(135deg,#eff6ff,#dbeafe)}.cloudy .weatherIcon{color:#2563eb}.drizzle{background:linear-gradient(135deg,#eff6ff,#bfdbfe)}.drizzle .weatherIcon{color:#0284c7}.rain{background:linear-gradient(135deg,#dbeafe,#bfdbfe)}.rain .weatherIcon{color:#2563eb}.storm{background:linear-gradient(135deg,#ede9fe,#c4b5fd)}.storm .weatherIcon{color:#7c3aed}.forecastBody{padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px}.pill{border-radius:10px;padding:7px;text-align:center;font-size:11px;font-weight:800}.pill b{display:block;font-size:13px;margin-top:2px}.rainPill{background:#dbeafe;color:#1d4ed8}.uvPill{background:#f3e8ff;color:#6d28d9}.sunPill{background:#fff7ed;color:#c2410c}.tempPill{background:#f1f5f9;color:#334155}.harvestBox{grid-column:1/-1;border-radius:12px;background:#fffbeb;border:1px solid #fde68a;text-align:center;padding:10px}.harvestBox small{display:block;color:#92400e;font-weight:900}.harvestBox strong{display:block;font-size:22px;color:#0f172a}.harvestBox span{font-size:12px;color:#92400e;font-weight:900}@media(max-width:1150px){.setupInfoGrid{grid-template-columns:repeat(2,1fr)}.summaryGrid{grid-template-columns:repeat(3,1fr)}.chartsGrid{grid-template-columns:1fr}.settingsGrid{grid-template-columns:repeat(2,1fr)}.metricRow{grid-template-columns:repeat(2,1fr)}.aiCard{grid-template-columns:1fr}.aiLogo{width:76px;height:76px;font-size:24px}.aiGauge{justify-self:start}}@media(max-width:720px){.setupInfoGrid{grid-template-columns:1fr}.setupInfoHeader{flex-direction:column}.planningGrid{grid-template-columns:1fr}.app{padding:10px}.hero{padding:14px;border-radius:18px}.heroTop,.sectionHeader{flex-direction:column}.hero h1{font-size:27px}.summaryGrid{grid-template-columns:repeat(2,1fr)}.summary strong{font-size:14px}.metricRow{grid-template-columns:1fr}.settingsGrid{grid-template-columns:1fr}.card{padding:12px;border-radius:14px}.forecastCard{min-width:205px}.aiMain{font-size:16px}}
.subSectionTitle{
  margin-bottom:12px;
}

.subSectionTitle h2{
  margin:0;
  font-size:18px;
  font-weight:1000;
  color:#0038b8;
  text-transform:uppercase;
}

.subSectionTitle p{
  margin:3px 0 0;
  color:#64748b;
  font-size:13px;
  font-weight:700;
}
.planningGrid{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:14px;
  align-items:start;
}

.planningColumn{
  display:flex;
  flex-direction:column;
}

.subPlanningHeader{
  min-height:58px;
  margin-bottom:10px;
  text-align:center;
}

.subPlanningHeader h2{
  margin:0;
  font-size:18px;
  font-weight:1000;
  color:#0038b8;
  text-transform:uppercase;
}

.subPlanningHeader p{
  margin:6px 0 0;
  color:#64748b;
  font-size:13px;
  font-weight:700;
}

.planningGrid h3{
  margin:0 0 10px;
  text-align:center;
  color:#0f172a;
  font-size:16px;
  font-weight:1000;
}
.badgeWrap{
  display:flex;
  align-items:center;
  gap:10px;
  flex-wrap:wrap;
}

.creatorTag{
  padding:8px 12px;
  border-radius:14px;
  background:#eff6ff;
  border:1px solid #bfdbfe;
  color:#1d4ed8;
  font-size:12px;
  font-weight:900;
  letter-spacing:.02em;
}
.animatedSun{
  width:110px;
  height:110px;
  border-radius:28px;
  display:flex;
  align-items:center;
  justify-content:center;
  position:relative;
  background:linear-gradient(135deg,#facc15,#fb923c);
  overflow:hidden;
  box-shadow:
    0 12px 24px rgba(251,146,60,.35),
    inset 0 0 30px rgba(255,255,255,.25);

  animation:sunFloat 3s ease-in-out infinite;
}

.sunFace{
  font-size:52px;
  animation:sunSpin 10s linear infinite;
}

.sunGlasses{
  position:absolute;
  font-size:28px;
  transform:translateY(2px);
  animation:glassesBounce 2s ease-in-out infinite;
}

@keyframes sunFloat{
  0%{transform:translateY(0px);}
  50%{transform:translateY(-6px);}
  100%{transform:translateY(0px);}
}

@keyframes sunSpin{
  0%{transform:rotate(0deg);}
  100%{transform:rotate(360deg);}
}

@keyframes glassesBounce{
  0%{transform:translateY(2px);}
  50%{transform:translateY(-2px);}
  100%{transform:translateY(2px);}
}
.statusBanner{
  margin:16px 0;
  padding:18px 20px;
  border-radius:18px;
  display:flex;
  justify-content:center;
  align-items:center;
  gap:16px;
  text-align:center;
  color:white;
  box-shadow:0 10px 24px rgba(15,23,42,.12);
}
.statusBanner > div{
  display:flex;
  flex-direction:column;
  align-items:center;
}

.statusBanner strong{
  font-size:20px;
  font-weight:1000;
}

.statusBanner p{
  margin:4px 0 0;
  font-weight:700;
}

.statusGood{background:linear-gradient(135deg,#22c55e,#15803d);}
.statusWarn{background:linear-gradient(135deg,#f59e0b,#ea580c);}
.statusBad{background:linear-gradient(135deg,#ef4444,#991b1b);}

.powerFlowCard,.solarGaugeCard{
  background:white;
  border:1px solid #e5e7eb;
  border-radius:18px;
  padding:18px;
  margin:16px 0;
  box-shadow:0 8px 22px rgba(15,23,42,.06);
}

.powerFlowCard h2,.solarGaugeCard h2{
  margin:0;
  font-size:18px;
  font-weight:1000;
  color:#0038b8;
  text-transform:uppercase;
}

.powerFlowCard p,.solarGaugeCard p{
  margin:4px 0 16px;
  color:#64748b;
  font-weight:700;
}

.flowDiagram{
  display:grid;
  grid-template-columns:1fr 90px 1fr 90px 1fr;
  align-items:center;
  gap:10px;
  position:relative;
}

.flowNode{
  min-height:110px;
  border-radius:18px;
  display:grid;
  place-items:center;
  text-align:center;
  font-size:32px;
  font-weight:1000;
  border:1px solid #e5e7eb;
  box-shadow:0 8px 20px rgba(15,23,42,.08);
}

.flowNode span{
  display:block;
  font-size:13px;
  color:#334155;
}

.flowNode b{
  display:block;
  font-size:16px;
  color:#0f172a;
}

.solarNode{background:linear-gradient(135deg,#fff7ed,#fed7aa);}
.inverterNode{background:linear-gradient(135deg,#eff6ff,#bfdbfe);}
.loadNode{background:linear-gradient(135deg,#f0fdf4,#bbf7d0);}
.batteryNode{background:linear-gradient(135deg,#fefce8,#fde68a);}

.flowLine{
  height:8px;
  border-radius:999px;
  background:#e2e8f0;
  overflow:hidden;
  position:relative;
}

.flowLine span{
  position:absolute;
  width:35px;
  height:8px;
  border-radius:999px;
  background:#ff7a00;
  animation:flowMove 1.3s linear infinite;
}

.batteryDrop{
  grid-column:3;
  display:flex;
  flex-direction:column;
  align-items:center;
  margin-top:16px;
}

.flowLine.vertical{
  width:8px;
  height:50px;
}

.flowLine.vertical span{
  width:8px;
  height:22px;
  animation:flowDown 1.3s linear infinite;
}

@keyframes flowMove{
  0%{left:-40px;}
  100%{left:100%;}
}

@keyframes flowDown{
  0%{top:-25px;}
  100%{top:100%;}
}

.solarGauge{
  display:grid;
  gap:8px;
}

.gaugeBar{
  height:22px;
  border-radius:999px;
  background:#e5e7eb;
  overflow:hidden;
}

.gaugeFill{
  height:100%;
  border-radius:999px;
  background:linear-gradient(90deg,#facc15,#fb923c,#22c55e);
  transition:.4s;
}

.solarGauge strong{
  font-size:24px;
  color:#0f172a;
}

.solarGauge span{
  color:#64748b;
  font-weight:800;
}

.theme-dark{
  background:#020617;
  color:#e5e7eb;
}

.theme-dark .card,
.theme-dark .setupInfoCard,
.theme-dark .powerFlowCard,
.theme-dark .solarGaugeCard,
.theme-dark .hero,
.theme-dark .metric,
.theme-dark .summary{
  background:#0f172a;
  color:#e5e7eb;
  border-color:#1e293b;
}

.theme-dark h1,
.theme-dark h2,
.theme-dark strong,
.theme-dark .metric strong,
.theme-dark .summary strong{
  color:#f8fafc;
}

.theme-dark p,
.theme-dark span,
.theme-dark small{
  color:#cbd5e1;
}

.theme-solar{
  background:linear-gradient(180deg,#fff7ed,#ffffff);
}

.theme-solar .hero{
  background:linear-gradient(135deg,#fff7ed,#ffedd5);
}

.theme-solar .card,
.theme-solar .setupInfoCard,
.theme-solar .powerFlowCard,
.theme-solar .solarGaugeCard{
  border-color:#fed7aa;
}

@media(max-width:720px){
  .flowDiagram{
    grid-template-columns:1fr;
  }

  .flowLine{
    height:36px;
    width:8px;
    justify-self:center;
  }

  .flowLine span{
    width:8px;
    height:22px;
    animation:flowDown 1.3s linear infinite;
  }

  .batteryDrop{
    grid-column:auto;
  }

  .tableWrap table{
    min-width:900px;
  }

  .sectionHeader .buttonGroup{
    width:100%;
  }

  .sectionHeader .buttonGroup .btn{
    flex:1;
    justify-content:center;
  }
}
.severityGrid{
  display:grid;
  grid-template-columns:repeat(7,1fr);
  gap:10px;
}

.severityCard{
  padding:14px;
  border-radius:14px;
  text-align:center;
  border:1px solid #e5e7eb;
  box-shadow:0 8px 18px rgba(15,23,42,.06);
}

.severityCard strong{
  display:block;
  font-size:14px;
  margin-bottom:6px;
}

.severityCard span{
  display:block;
  font-size:18px;
  font-weight:1000;
  text-transform:uppercase;
}

.severityCard small{
  display:block;
  margin-top:5px;
  font-weight:800;
}

.severityCard p{
  margin:8px 0 0;
  font-size:12px;
  font-weight:800;
}

.severityExcellent{
  background:linear-gradient(135deg,#dcfce7,#bbf7d0);
  color:#14532d;
}

.severityGood{
  background:linear-gradient(135deg,#ecfdf5,#d1fae5);
  color:#065f46;
}

.severityModerate{
  background:linear-gradient(135deg,#fef9c3,#fde68a);
  color:#78350f;
}

.severityWeak{
  background:linear-gradient(135deg,#ffedd5,#fed7aa);
  color:#9a3412;
}

.severityCritical{
  background:linear-gradient(135deg,#fee2e2,#fecaca);
  color:#7f1d1d;
}

.severityNeutral{
  background:#f8fafc;
  color:#475569;
}

@media(max-width:1150px){
  .severityGrid{
    grid-template-columns:repeat(3,1fr);
  }
}

@media(max-width:720px){
  .severityGrid{
    grid-template-columns:1fr;
  }
}

/* Mobile + new battery calculator improvements */
.chartBox{width:100%;height:280px;min-height:280px;position:relative;display:block;background:#ffffff;border-radius:12px}.smallChartBox{height:230px;min-height:230px;margin-top:8px}.chartBox .recharts-responsive-container{width:100%!important;height:100%!important;min-height:100%!important}.chartBox svg{overflow:visible}.chartBox .recharts-surface{overflow:visible}.chartBox .recharts-cartesian-grid line{stroke:#dbe3ee!important}.chartBox .recharts-line-curve{stroke-opacity:1!important;stroke-width:4px!important}.chartBox .recharts-area-curve{stroke-opacity:1!important;stroke-width:4px!important}.chartBox .recharts-area-area{fill-opacity:.65!important}.chartBox .recharts-bar-rectangle path{fill-opacity:1!important;opacity:1!important}.calculatorChartCard{grid-column:1 / -1;border:1px solid #e2e8f0;background:#ffffff;border-radius:16px;padding:14px}.calculatorChartCard h3{margin:0 0 8px;color:#0038b8;font-size:15px;text-transform:uppercase}.toolTabsCard{overflow:hidden}.tabButtons{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}.tabButton{border:1px solid #cbd5e1;background:#fff;border-radius:12px;padding:10px 14px;font-weight:900;color:#334155;cursor:pointer}.tabButton.active{background:#ff7a00;color:#fff;border-color:#ff7a00}.batteryCalcGrid{display:grid;grid-template-columns:1.3fr .7fr;gap:14px;align-items:stretch}.batteryCalcInputs{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}.solarChargeInputs{grid-template-columns:repeat(4,1fr)}.batteryCalcResult{border-radius:16px;background:linear-gradient(135deg,#fff7ed,#eff6ff);border:1px solid #fed7aa;padding:16px;display:flex;flex-direction:column;justify-content:center}.batteryCalcResult h3{margin:0 0 8px;color:#0038b8;font-size:16px;text-transform:uppercase}.batteryCalcResult strong{font-size:34px;font-weight:1000;color:#c2410c;line-height:1.1}.batteryCalcResult p{margin:6px 0;color:#334155;font-weight:700}.batteryCalcResult small{margin-top:8px;color:#64748b;font-weight:700;line-height:1.4}.recharts-wrapper{max-width:100%}@media(max-width:900px){.batteryCalcGrid{grid-template-columns:1fr}.batteryCalcInputs{grid-template-columns:repeat(2,1fr)}.summaryGrid{grid-template-columns:repeat(2,minmax(0,1fr))!important}.chartsGrid{grid-template-columns:1fr!important}.metricRow{grid-template-columns:1fr!important}.heroButtons{width:100%}.heroButtons .btn{flex:1;justify-content:center}.flowDiagram{overflow-x:auto;justify-content:flex-start}.tableWrap,.miniTableWrap{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}}@media(max-width:520px){.app{padding:8px!important}.hero{padding:12px!important}.hero h1{font-size:22px!important}.summary{padding:10px;gap:8px}.summaryIcon{width:34px!important;height:34px!important}.summary strong{font-size:13px!important}.summary span{font-size:9px!important}.batteryCalcInputs{grid-template-columns:1fr}.batteryCalcResult strong{font-size:28px}.sectionHeader{gap:8px}.buttonGroup{width:100%}.buttonGroup .btn{width:100%;justify-content:center}table{font-size:12px}.forecastCard{min-width:185px!important}.aiCard{padding:14px!important}.aiText h2{font-size:17px!important}.aiMain{font-size:15px!important}}

`;
