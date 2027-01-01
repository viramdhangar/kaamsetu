package in.kaamsetu.api.listing;

import java.time.Instant;
import java.time.LocalDate;

public record ListingView(
        String id,
        String ownerId,
        String ownerName,
        String ownerPhotoUrl,
        ListingKind kind,
        String workDescription,
        String village,
        Double latitude,
        Double longitude,
        LocalDate startDate,
        LocalDate endDate,
        int peopleCount,
        int dailyWage,
        ListingStatus status,
        Instant createdAt,
        Double distanceKm
) {
    public static ListingView from(WorkListing listing, Double distanceKm, String ownerPhotoUrl) {
        return new ListingView(listing.getId(), listing.getOwnerId(), listing.getOwnerName(), ownerPhotoUrl,
                listing.getKind(), listing.getWorkDescription(), listing.getVillage(),
                listing.getLatitude(), listing.getLongitude(), listing.getStartDate(),
                listing.getEndDate(), listing.getPeopleCount(), listing.getDailyWage(),
                listing.getStatus(), listing.getCreatedAt(), distanceKm);
    }
}
