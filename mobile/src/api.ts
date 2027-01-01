export type ListingKind = 'AVAILABILITY' | 'REQUIREMENT';
export type RequestStatus = 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED';

export type DemoSession = {
  userId: string;
  displayName: string;
  village: string;
  phone: string;
  mode: string;
};

export type Listing = {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhotoUrl: string | null;
  kind: ListingKind;
  workDescription: string;
  village: string;
  latitude: number | null;
  longitude: number | null;
  startDate: string;
  endDate: string;
  peopleCount: number;
  dailyWage: number;
  status: 'ACTIVE' | 'FILLED' | 'WITHDRAWN' | 'EXPIRED';
  createdAt: string;
  distanceKm: number | null;
};

export type DiscoveryResponse = {
  items: Listing[];
  page: number;
  size: number;
  totalItems: number;
  hasMore: boolean;
};

export type BookingRequest = {
  id: string;
  listingId: string;
  applicantId: string;
  applicantName: string;
  applicantPhone: string | null;
  recipientId: string;
  recipientName: string;
  recipientPhone: string | null;
  workDescription: string;
  village: string;
  startDate: string;
  endDate: string;
  peopleCount: number;
  dailyWage: number;
  status: RequestStatus;
  createdAt: string;
  cancellationReason: string | null;
};

export type LocationPoint = { latitude: number; longitude: number };
export type ListingPayload = {
  ownerId: string;
  ownerName: string;
  ownerPhone: string;
  workDescription: string;
  village: string;
  latitude: number | null;
  longitude: number | null;
  startDate: string;
  endDate: string;
  peopleCount: number;
  dailyWage: number;
};

const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8080/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
  } catch {
    throw new ApiError('सर्वर से संपर्क नहीं हो पाया। API चालू करें और फोन की नेटवर्क सेटिंग जाँचें।');
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new ApiError(problem?.detail ?? 'कुछ ठीक नहीं हुआ। कृपया फिर कोशिश करें।', response.status);
  }
  return response.json() as Promise<T>;
}

const queryString = (values: Record<string, string | number | undefined>) => {
  const parts = Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

export const getDemoSession = () => request<DemoSession>('/auth/demo');

export function discover(kind: 'jobs' | 'workers', location: LocationPoint | null, work = '', village = '', page = 0) {
  const path = kind === 'jobs' ? '/discovery/jobs' : '/discovery/workers';
  return request<DiscoveryResponse>(path + queryString({
    latitude: location?.latitude,
    longitude: location?.longitude,
    work: work || undefined,
    village: village || undefined,
    page,
    size: 20,
  }));
}

export function createListing(kind: 'availability' | 'requirements', payload: ListingPayload) {
  return request<Listing>(`/listings/${kind}`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function uploadProfilePhoto(ownerId: string, uri: string) {
  const body = new FormData();
  body.append('photo', { uri, name: 'profile-photo.jpg', type: 'image/jpeg' } as unknown as Blob);
  const response = await fetch(`${API_BASE_URL}/profile-photos/${encodeURIComponent(ownerId)}`, {
    method: 'PUT',
    body,
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new ApiError(problem?.detail ?? 'फोटो अपलोड नहीं हुई। कृपया फिर कोशिश करें।', response.status);
  }
  return response.json() as Promise<{ photoUrl: string }>;
}

export async function deleteProfilePhoto(ownerId: string) {
  const response = await fetch(`${API_BASE_URL}/profile-photos/${encodeURIComponent(ownerId)}`, { method: 'DELETE' });
  if (!response.ok) throw new ApiError('फोटो हटाई नहीं जा सकी। कृपया फिर कोशिश करें।', response.status);
}

export function resolveProfilePhotoUrl(photoUrl: string) {
  if (/^https?:\/\//i.test(photoUrl)) return photoUrl;
  return `${API_BASE_URL.replace(/\/api\/v1$/, '')}${photoUrl.startsWith('/') ? photoUrl : `/${photoUrl}`}`;
}

export function getMyListings(ownerId: string) {
  return request<Listing[]>(`/listings/mine${queryString({ ownerId })}`);
}

export function getListingMatches(listingId: string) {
  return request<Listing[]>(`/listings/${encodeURIComponent(listingId)}/matches`);
}

export function createBookingRequest(payload: { listingId: string; applicantId: string; applicantName: string; applicantPhone: string; peopleCount: number }) {
  return request<BookingRequest>('/requests', { method: 'POST', body: JSON.stringify(payload) });
}

export function getBookings(userId: string) {
  return request<BookingRequest[]>(`/bookings${queryString({ userId })}`);
}

export function getWorkerCapacity(userId: string, startDate: string, endDate: string) {
  return request<{ availableWorkers: number }>(`/worker-capacity${queryString({ userId, startDate, endDate })}`);
}

export function getListingCapacity(listingId: string) {
  return request<{ availableWorkers: number }>(`/listing-capacity${queryString({ listingId })}`);
}

export function respondToRequest(id: string, actorId: string, decision: 'ACCEPT' | 'DECLINE') {
  return request<BookingRequest>(`/requests/${encodeURIComponent(id)}/respond`, {
    method: 'POST',
    body: JSON.stringify({ actorId, decision }),
  });
}

export function cancelBookingRequest(id: string, actorId: string, reason: string) {
  return request<BookingRequest>(`/requests/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ actorId, reason }),
  });
}

export const apiBaseUrl = API_BASE_URL;
