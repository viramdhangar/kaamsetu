package in.kaamsetu.api.listing;

import java.util.List;

public record DiscoveryResponse(List<ListingView> items, int page, int size, long totalItems, boolean hasMore) {
}
