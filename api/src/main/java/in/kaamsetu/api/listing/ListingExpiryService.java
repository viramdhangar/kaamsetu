package in.kaamsetu.api.listing;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Component
public class ListingExpiryService {
    private final WorkListingRepository listings;

    public ListingExpiryService(WorkListingRepository listings) {
        this.listings = listings;
    }

    @Scheduled(fixedDelayString = "${marketplace.expiry-check-ms:60000}")
    @Transactional
    public void expireOldListings() {
        listings.findByStatusAndCreatedAtBefore(ListingStatus.ACTIVE, Instant.now().minus(24, ChronoUnit.HOURS))
                .forEach(listing -> listing.setStatus(ListingStatus.EXPIRED));
    }
}
