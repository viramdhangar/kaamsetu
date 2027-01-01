package in.kaamsetu.api.listing;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class ListingController {
    private final MarketplaceService marketplace;

    public ListingController(MarketplaceService marketplace) {
        this.marketplace = marketplace;
    }

    @GetMapping("/discovery/jobs")
    public DiscoveryResponse jobs(@RequestParam(required = false) Double latitude,
                                  @RequestParam(required = false) Double longitude,
                                  @RequestParam(required = false) String work,
                                  @RequestParam(required = false) String village,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "20") int size) {
        return marketplace.discover(ListingKind.REQUIREMENT, latitude, longitude, work, village, page, size);
    }

    @GetMapping("/discovery/workers")
    public DiscoveryResponse workers(@RequestParam(required = false) Double latitude,
                                     @RequestParam(required = false) Double longitude,
                                     @RequestParam(required = false) String work,
                                     @RequestParam(required = false) String village,
                                     @RequestParam(defaultValue = "0") int page,
                                     @RequestParam(defaultValue = "20") int size) {
        return marketplace.discover(ListingKind.AVAILABILITY, latitude, longitude, work, village, page, size);
    }

    @GetMapping("/listings/mine")
    public List<ListingView> myListings(@RequestParam String ownerId) {
        return marketplace.findMyListings(ownerId);
    }

    @GetMapping("/listings/{listingId}/matches")
    public List<ListingView> matches(@org.springframework.web.bind.annotation.PathVariable String listingId) {
        return marketplace.findMatches(listingId);
    }

    @PostMapping("/listings/availability")
    public ListingView createAvailability(@Valid @RequestBody CreateListingRequest body) {
        return marketplace.createListing(body, ListingKind.AVAILABILITY);
    }

    @PostMapping("/listings/requirements")
    public ListingView createRequirement(@Valid @RequestBody CreateListingRequest body) {
        return marketplace.createListing(body, ListingKind.REQUIREMENT);
    }
}
