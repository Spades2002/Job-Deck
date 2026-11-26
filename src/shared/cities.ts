import type { Market } from './types';

export interface CityPoint {
  name: string;
  country: Market;
  /** County, region or state used to group the city dropdown. */
  region: string;
  lat: number;
  lng: number;
  aliases?: string[];
}

// Built-in gazetteer: main cities for every UK region and nation and every Indian state, so a map click
// or a dropdown choice can be turned into a city name offline.
export const CITIES: CityPoint[] = [
  { name: 'London', country: 'UK', region: 'Greater London', lat: 51.5072, lng: -0.1276, aliases: ['Greater London'] },
  { name: 'Croydon', country: 'UK', region: 'Greater London', lat: 51.3762, lng: -0.0982 },
  { name: 'Uxbridge', country: 'UK', region: 'Greater London', lat: 51.5461, lng: -0.4797 },
  { name: 'Brighton', country: 'UK', region: 'South East England', lat: 50.8225, lng: -0.1372 },
  { name: 'Southampton', country: 'UK', region: 'South East England', lat: 50.9097, lng: -1.4044 },
  { name: 'Portsmouth', country: 'UK', region: 'South East England', lat: 50.8198, lng: -1.088 },
  { name: 'Reading', country: 'UK', region: 'South East England', lat: 51.4543, lng: -0.9781 },
  { name: 'Milton Keynes', country: 'UK', region: 'South East England', lat: 52.0406, lng: -0.7594 },
  { name: 'Oxford', country: 'UK', region: 'South East England', lat: 51.752, lng: -1.2577 },
  { name: 'Guildford', country: 'UK', region: 'South East England', lat: 51.2362, lng: -0.5704 },
  { name: 'Maidstone', country: 'UK', region: 'South East England', lat: 51.272, lng: 0.529 },
  { name: 'Canterbury', country: 'UK', region: 'South East England', lat: 51.2802, lng: 1.0789 },
  { name: 'Crawley', country: 'UK', region: 'South East England', lat: 51.1092, lng: -0.1872 },
  { name: 'Slough', country: 'UK', region: 'South East England', lat: 51.5105, lng: -0.595 },
  { name: 'Winchester', country: 'UK', region: 'South East England', lat: 51.0632, lng: -1.308 },
  { name: 'Basingstoke', country: 'UK', region: 'South East England', lat: 51.2665, lng: -1.0876 },
  { name: 'Bristol', country: 'UK', region: 'South West England', lat: 51.4545, lng: -2.5879 },
  { name: 'Bath', country: 'UK', region: 'South West England', lat: 51.3758, lng: -2.3599 },
  { name: 'Exeter', country: 'UK', region: 'South West England', lat: 50.7184, lng: -3.5339 },
  { name: 'Plymouth', country: 'UK', region: 'South West England', lat: 50.3755, lng: -4.1427 },
  { name: 'Swindon', country: 'UK', region: 'South West England', lat: 51.5558, lng: -1.7797 },
  { name: 'Gloucester', country: 'UK', region: 'South West England', lat: 51.8642, lng: -2.2382 },
  { name: 'Cheltenham', country: 'UK', region: 'South West England', lat: 51.8994, lng: -2.0783 },
  { name: 'Bournemouth', country: 'UK', region: 'South West England', lat: 50.7192, lng: -1.8808 },
  { name: 'Truro', country: 'UK', region: 'South West England', lat: 50.263, lng: -5.051 },
  { name: 'Taunton', country: 'UK', region: 'South West England', lat: 51.0145, lng: -3.1029 },
  { name: 'Yeovil', country: 'UK', region: 'South West England', lat: 50.9425, lng: -2.633 },
  { name: 'Cambridge', country: 'UK', region: 'East of England', lat: 52.2053, lng: 0.1218 },
  { name: 'Norwich', country: 'UK', region: 'East of England', lat: 52.6309, lng: 1.2974 },
  { name: 'Ipswich', country: 'UK', region: 'East of England', lat: 52.0567, lng: 1.1482 },
  { name: 'Peterborough', country: 'UK', region: 'East of England', lat: 52.5695, lng: -0.2405 },
  { name: 'Colchester', country: 'UK', region: 'East of England', lat: 51.8959, lng: 0.8919 },
  { name: 'Chelmsford', country: 'UK', region: 'East of England', lat: 51.7356, lng: 0.4685 },
  { name: 'Luton', country: 'UK', region: 'East of England', lat: 51.8787, lng: -0.42 },
  { name: 'Watford', country: 'UK', region: 'East of England', lat: 51.655, lng: -0.3958 },
  { name: 'Stevenage', country: 'UK', region: 'East of England', lat: 51.9038, lng: -0.1966 },
  { name: 'Nottingham', country: 'UK', region: 'East Midlands', lat: 52.9548, lng: -1.1581 },
  { name: 'Leicester', country: 'UK', region: 'East Midlands', lat: 52.6369, lng: -1.1398 },
  { name: 'Derby', country: 'UK', region: 'East Midlands', lat: 52.9225, lng: -1.4746 },
  { name: 'Loughborough', country: 'UK', region: 'East Midlands', lat: 52.7721, lng: -1.2062 },
  { name: 'Northampton', country: 'UK', region: 'East Midlands', lat: 52.2405, lng: -0.9027 },
  { name: 'Lincoln', country: 'UK', region: 'East Midlands', lat: 53.2307, lng: -0.5406 },
  { name: 'Birmingham', country: 'UK', region: 'West Midlands', lat: 52.4862, lng: -1.8904 },
  { name: 'Coventry', country: 'UK', region: 'West Midlands', lat: 52.4068, lng: -1.5197 },
  { name: 'Wolverhampton', country: 'UK', region: 'West Midlands', lat: 52.587, lng: -2.1288 },
  { name: 'Stoke-on-Trent', country: 'UK', region: 'West Midlands', lat: 53.0027, lng: -2.1794 },
  { name: 'Worcester', country: 'UK', region: 'West Midlands', lat: 52.1936, lng: -2.2216 },
  { name: 'Warwick', country: 'UK', region: 'West Midlands', lat: 52.282, lng: -1.5849 },
  { name: 'Telford', country: 'UK', region: 'West Midlands', lat: 52.6766, lng: -2.4469 },
  { name: 'Hereford', country: 'UK', region: 'West Midlands', lat: 52.0565, lng: -2.716 },
  { name: 'Manchester', country: 'UK', region: 'North West England', lat: 53.4808, lng: -2.2426 },
  { name: 'Liverpool', country: 'UK', region: 'North West England', lat: 53.4084, lng: -2.9916 },
  { name: 'Warrington', country: 'UK', region: 'North West England', lat: 53.39, lng: -2.597 },
  { name: 'Preston', country: 'UK', region: 'North West England', lat: 53.7632, lng: -2.7031 },
  { name: 'Blackpool', country: 'UK', region: 'North West England', lat: 53.8175, lng: -3.0357 },
  { name: 'Bolton', country: 'UK', region: 'North West England', lat: 53.5769, lng: -2.4282 },
  { name: 'Carlisle', country: 'UK', region: 'North West England', lat: 54.8925, lng: -2.9329 },
  { name: 'Lancaster', country: 'UK', region: 'North West England', lat: 54.0466, lng: -2.8007 },
  { name: 'Chester', country: 'UK', region: 'North West England', lat: 53.1905, lng: -2.8908 },
  { name: 'Crewe', country: 'UK', region: 'North West England', lat: 53.0979, lng: -2.4425 },
  { name: 'Leeds', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.8008, lng: -1.5491 },
  { name: 'Sheffield', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.3811, lng: -1.4701 },
  { name: 'York', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.959, lng: -1.0815 },
  { name: 'Bradford', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.795, lng: -1.7594 },
  { name: 'Hull', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.7457, lng: -0.3367 },
  { name: 'Wakefield', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.683, lng: -1.4977 },
  { name: 'Doncaster', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.5228, lng: -1.1285 },
  { name: 'Harrogate', country: 'UK', region: 'Yorkshire and the Humber', lat: 53.9921, lng: -1.5418 },
  { name: 'Newcastle', country: 'UK', region: 'North East England', lat: 54.9783, lng: -1.6178, aliases: ['Newcastle upon Tyne'] },
  { name: 'Sunderland', country: 'UK', region: 'North East England', lat: 54.9069, lng: -1.3838 },
  { name: 'Durham', country: 'UK', region: 'North East England', lat: 54.7761, lng: -1.5733 },
  { name: 'Middlesbrough', country: 'UK', region: 'North East England', lat: 54.5742, lng: -1.2349 },
  { name: 'Darlington', country: 'UK', region: 'North East England', lat: 54.5236, lng: -1.5528 },
  { name: 'Edinburgh', country: 'UK', region: 'Scotland', lat: 55.9533, lng: -3.1883 },
  { name: 'Glasgow', country: 'UK', region: 'Scotland', lat: 55.8642, lng: -4.2518 },
  { name: 'Aberdeen', country: 'UK', region: 'Scotland', lat: 57.1497, lng: -2.0943 },
  { name: 'Dundee', country: 'UK', region: 'Scotland', lat: 56.462, lng: -2.9707 },
  { name: 'Inverness', country: 'UK', region: 'Scotland', lat: 57.4778, lng: -4.2247 },
  { name: 'Stirling', country: 'UK', region: 'Scotland', lat: 56.1165, lng: -3.9369 },
  { name: 'Perth', country: 'UK', region: 'Scotland', lat: 56.395, lng: -3.4308 },
  { name: 'Cardiff', country: 'UK', region: 'Wales', lat: 51.4816, lng: -3.1791 },
  { name: 'Swansea', country: 'UK', region: 'Wales', lat: 51.6214, lng: -3.9436 },
  { name: 'Newport', country: 'UK', region: 'Wales', lat: 51.5842, lng: -2.9977 },
  { name: 'Wrexham', country: 'UK', region: 'Wales', lat: 53.0462, lng: -2.993 },
  { name: 'Bangor', country: 'UK', region: 'Wales', lat: 53.2274, lng: -4.1293 },
  { name: 'Belfast', country: 'UK', region: 'Northern Ireland', lat: 54.5973, lng: -5.9301 },
  { name: 'Derry', country: 'UK', region: 'Northern Ireland', lat: 54.9966, lng: -7.3086, aliases: ['Londonderry'] },
  { name: 'Lisburn', country: 'UK', region: 'Northern Ireland', lat: 54.5162, lng: -6.058 },
  { name: 'Bengaluru', country: 'India', region: 'Karnataka', lat: 12.9716, lng: 77.5946, aliases: ['Bangalore'] },
  { name: 'Mysuru', country: 'India', region: 'Karnataka', lat: 12.2958, lng: 76.6394, aliases: ['Mysore'] },
  { name: 'Mangaluru', country: 'India', region: 'Karnataka', lat: 12.9141, lng: 74.856, aliases: ['Mangalore'] },
  { name: 'Hubballi', country: 'India', region: 'Karnataka', lat: 15.3647, lng: 75.124, aliases: ['Hubli'] },
  { name: 'Mumbai', country: 'India', region: 'Maharashtra', lat: 19.076, lng: 72.8777 },
  { name: 'Pune', country: 'India', region: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
  { name: 'Nagpur', country: 'India', region: 'Maharashtra', lat: 21.1458, lng: 79.0882 },
  { name: 'Nashik', country: 'India', region: 'Maharashtra', lat: 19.9975, lng: 73.7898 },
  { name: 'Thane', country: 'India', region: 'Maharashtra', lat: 19.2183, lng: 72.9781 },
  { name: 'Aurangabad', country: 'India', region: 'Maharashtra', lat: 19.8762, lng: 75.3433 },
  { name: 'Chennai', country: 'India', region: 'Tamil Nadu', lat: 13.0827, lng: 80.2707 },
  { name: 'Coimbatore', country: 'India', region: 'Tamil Nadu', lat: 11.0168, lng: 76.9558 },
  { name: 'Madurai', country: 'India', region: 'Tamil Nadu', lat: 9.9252, lng: 78.1198 },
  { name: 'Tiruchirappalli', country: 'India', region: 'Tamil Nadu', lat: 10.7905, lng: 78.7047, aliases: ['Trichy'] },
  { name: 'Hosur', country: 'India', region: 'Tamil Nadu', lat: 12.7409, lng: 77.8253 },
  { name: 'Hyderabad', country: 'India', region: 'Telangana', lat: 17.385, lng: 78.4867 },
  { name: 'Warangal', country: 'India', region: 'Telangana', lat: 17.9689, lng: 79.5941 },
  { name: 'Visakhapatnam', country: 'India', region: 'Andhra Pradesh', lat: 17.6868, lng: 83.2185, aliases: ['Vizag'] },
  { name: 'Vijayawada', country: 'India', region: 'Andhra Pradesh', lat: 16.5062, lng: 80.648 },
  { name: 'Tirupati', country: 'India', region: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192 },
  { name: 'Delhi', country: 'India', region: 'Delhi NCR', lat: 28.6139, lng: 77.209, aliases: ['New Delhi', 'Delhi NCR'] },
  { name: 'Gurugram', country: 'India', region: 'Delhi NCR', lat: 28.4595, lng: 77.0266, aliases: ['Gurgaon'] },
  { name: 'Noida', country: 'India', region: 'Delhi NCR', lat: 28.5355, lng: 77.391 },
  { name: 'Faridabad', country: 'India', region: 'Delhi NCR', lat: 28.4089, lng: 77.3178 },
  { name: 'Ghaziabad', country: 'India', region: 'Delhi NCR', lat: 28.6692, lng: 77.4538 },
  { name: 'Lucknow', country: 'India', region: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462 },
  { name: 'Kanpur', country: 'India', region: 'Uttar Pradesh', lat: 26.4499, lng: 80.3319 },
  { name: 'Varanasi', country: 'India', region: 'Uttar Pradesh', lat: 25.3176, lng: 82.9739 },
  { name: 'Agra', country: 'India', region: 'Uttar Pradesh', lat: 27.1767, lng: 78.0081 },
  { name: 'Prayagraj', country: 'India', region: 'Uttar Pradesh', lat: 25.4358, lng: 81.8463, aliases: ['Allahabad'] },
  { name: 'Kolkata', country: 'India', region: 'West Bengal', lat: 22.5726, lng: 88.3639, aliases: ['Calcutta'] },
  { name: 'Durgapur', country: 'India', region: 'West Bengal', lat: 23.5204, lng: 87.3119 },
  { name: 'Siliguri', country: 'India', region: 'West Bengal', lat: 26.7271, lng: 88.3953 },
  { name: 'Ahmedabad', country: 'India', region: 'Gujarat', lat: 23.0225, lng: 72.5714 },
  { name: 'Vadodara', country: 'India', region: 'Gujarat', lat: 22.3072, lng: 73.1812, aliases: ['Baroda'] },
  { name: 'Surat', country: 'India', region: 'Gujarat', lat: 21.1702, lng: 72.8311 },
  { name: 'Rajkot', country: 'India', region: 'Gujarat', lat: 22.3039, lng: 70.8022 },
  { name: 'Gandhinagar', country: 'India', region: 'Gujarat', lat: 23.2156, lng: 72.6369 },
  { name: 'Jaipur', country: 'India', region: 'Rajasthan', lat: 26.9124, lng: 75.7873 },
  { name: 'Jodhpur', country: 'India', region: 'Rajasthan', lat: 26.2389, lng: 73.0243 },
  { name: 'Udaipur', country: 'India', region: 'Rajasthan', lat: 24.5854, lng: 73.7125 },
  { name: 'Kota', country: 'India', region: 'Rajasthan', lat: 25.2138, lng: 75.8648 },
  { name: 'Kochi', country: 'India', region: 'Kerala', lat: 9.9312, lng: 76.2673, aliases: ['Cochin'] },
  { name: 'Thiruvananthapuram', country: 'India', region: 'Kerala', lat: 8.5241, lng: 76.9366, aliases: ['Trivandrum'] },
  { name: 'Kozhikode', country: 'India', region: 'Kerala', lat: 11.2588, lng: 75.7804, aliases: ['Calicut'] },
  { name: 'Indore', country: 'India', region: 'Madhya Pradesh', lat: 22.7196, lng: 75.8577 },
  { name: 'Bhopal', country: 'India', region: 'Madhya Pradesh', lat: 23.2599, lng: 77.4126 },
  { name: 'Jabalpur', country: 'India', region: 'Madhya Pradesh', lat: 23.1815, lng: 79.9864 },
  { name: 'Gwalior', country: 'India', region: 'Madhya Pradesh', lat: 26.2183, lng: 78.1828 },
  { name: 'Chandigarh', country: 'India', region: 'Punjab and Chandigarh', lat: 30.7333, lng: 76.7794 },
  { name: 'Ludhiana', country: 'India', region: 'Punjab and Chandigarh', lat: 30.901, lng: 75.8573 },
  { name: 'Amritsar', country: 'India', region: 'Punjab and Chandigarh', lat: 31.634, lng: 74.8723 },
  { name: 'Mohali', country: 'India', region: 'Punjab and Chandigarh', lat: 30.7046, lng: 76.7179 },
  { name: 'Panipat', country: 'India', region: 'Haryana', lat: 29.3909, lng: 76.9635 },
  { name: 'Ambala', country: 'India', region: 'Haryana', lat: 30.3782, lng: 76.7767 },
  { name: 'Hisar', country: 'India', region: 'Haryana', lat: 29.1492, lng: 75.7217 },
  { name: 'Bhubaneswar', country: 'India', region: 'Odisha', lat: 20.2961, lng: 85.8245 },
  { name: 'Cuttack', country: 'India', region: 'Odisha', lat: 20.4625, lng: 85.883 },
  { name: 'Rourkela', country: 'India', region: 'Odisha', lat: 22.2604, lng: 84.8536 },
  { name: 'Patna', country: 'India', region: 'Bihar and Jharkhand', lat: 25.5941, lng: 85.1376 },
  { name: 'Ranchi', country: 'India', region: 'Bihar and Jharkhand', lat: 23.3441, lng: 85.3096 },
  { name: 'Jamshedpur', country: 'India', region: 'Bihar and Jharkhand', lat: 22.8046, lng: 86.2029 },
  { name: 'Raipur', country: 'India', region: 'Chhattisgarh', lat: 21.2514, lng: 81.6296 },
  { name: 'Bhilai', country: 'India', region: 'Chhattisgarh', lat: 21.2094, lng: 81.3784 },
  { name: 'Dehradun', country: 'India', region: 'Uttarakhand and Himachal', lat: 30.3165, lng: 78.0322 },
  { name: 'Shimla', country: 'India', region: 'Uttarakhand and Himachal', lat: 31.1048, lng: 77.1734 },
  { name: 'Haridwar', country: 'India', region: 'Uttarakhand and Himachal', lat: 29.9457, lng: 78.1642 },
  { name: 'Srinagar', country: 'India', region: 'Jammu and Kashmir', lat: 34.0837, lng: 74.7973 },
  { name: 'Jammu', country: 'India', region: 'Jammu and Kashmir', lat: 32.7266, lng: 74.857 },
  { name: 'Guwahati', country: 'India', region: 'Assam and North East', lat: 26.1445, lng: 91.7362 },
  { name: 'Shillong', country: 'India', region: 'Assam and North East', lat: 25.5788, lng: 91.8933 },
  { name: 'Imphal', country: 'India', region: 'Assam and North East', lat: 24.817, lng: 93.9368 },
  { name: 'Panaji', country: 'India', region: 'Goa', lat: 15.4909, lng: 73.8278 },
  { name: 'Margao', country: 'India', region: 'Goa', lat: 15.2832, lng: 73.9862 },
  { name: 'Puducherry', country: 'India', region: 'Puducherry', lat: 11.9416, lng: 79.8083, aliases: ['Pondicherry'] },
];

/** Cities grouped by region for dropdowns, in gazetteer order. */
export function citiesByRegion(country: Market): Array<{ region: string; cities: CityPoint[] }> {
  const groups: Array<{ region: string; cities: CityPoint[] }> = [];
  for (const c of CITIES) {
    if (c.country !== country) continue;
    let g = groups.find((x) => x.region === c.region);
    if (!g) groups.push((g = { region: c.region, cities: [] }));
    g.cities.push(c);
  }
  return groups;
}

export function distanceMiles(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function nearestCity(lat: number, lng: number): { city: CityPoint; miles: number } {
  let best = CITIES[0];
  let bestMiles = Infinity;
  for (const c of CITIES) {
    const d = distanceMiles(lat, lng, c.lat, c.lng);
    if (d < bestMiles) {
      best = c;
      bestMiles = d;
    }
  }
  return { city: best, miles: bestMiles };
}

/** Which of the two supported countries a map point belongs to, or null when it is neither. */
export function countryForPoint(lat: number, lng: number): Market | null {
  if (lat >= 49.8 && lat <= 60.95 && lng >= -8.7 && lng <= 1.9) return 'UK';
  if (lat >= 6.4 && lat <= 35.8 && lng >= 68 && lng <= 97.6) return 'India';
  return null;
}

export function citiesWithin(lat: number, lng: number, radiusMiles: number): CityPoint[] {
  return CITIES.filter((c) => distanceMiles(lat, lng, c.lat, c.lng) <= radiusMiles);
}
