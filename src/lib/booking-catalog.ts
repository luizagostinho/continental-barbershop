export type BookingService = {
  id: string;
  name: string;
  priceCents: number;
  durationMinutes: number;
  time: string;
  price: number;
};

export const starterServices: BookingService[] = [
  { id: "barba", name: "Barba", priceCents: 2500, durationMinutes: 20, time: "20min", price: 25 },
  { id: "corte", name: "Corte", priceCents: 4000, durationMinutes: 30, time: "30min", price: 40 },
  { id: "corte-barba", name: "Corte e barba", priceCents: 5500, durationMinutes: 40, time: "40min", price: 55 },
  { id: "corte-sobrancelha", name: "Corte e sobrancelha", priceCents: 4500, durationMinutes: 30, time: "30min", price: 45 },
  { id: "pezinho", name: "Pezinho", priceCents: 2000, durationMinutes: 10, time: "10min", price: 20 },
  { id: "sobrancelha", name: "Sobrancelha", priceCents: 1500, durationMinutes: 5, time: "05min", price: 15 },
];

export const starterBarbers = [{ id: "eduardo-souza", name: "Eduardo Souza" }];

export function minutesLabel(minutes: number) {
  return `${String(minutes).padStart(2, "0")}min`;
}
