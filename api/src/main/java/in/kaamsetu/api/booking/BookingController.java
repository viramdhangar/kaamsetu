package in.kaamsetu.api.booking;

import in.kaamsetu.api.listing.MarketplaceService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1")
public class BookingController {
    private final MarketplaceService marketplace;

    public BookingController(MarketplaceService marketplace) {
        this.marketplace = marketplace;
    }

    @PostMapping("/requests")
    public BookingRequestView create(@Valid @RequestBody CreateBookingRequest body) {
        return marketplace.createRequest(body);
    }

    @GetMapping("/bookings")
    public List<BookingRequestView> bookings(@RequestParam String userId) {
        return marketplace.bookingsFor(userId);
    }

    @GetMapping("/worker-capacity")
    public WorkerCapacityView workerCapacity(@RequestParam String userId,
                                             @RequestParam LocalDate startDate,
                                             @RequestParam LocalDate endDate) {
        return new WorkerCapacityView(marketplace.availableWorkerCapacity(userId, startDate, endDate));
    }

    @GetMapping("/listing-capacity")
    public WorkerCapacityView listingCapacity(@RequestParam String listingId) {
        return new WorkerCapacityView(marketplace.remainingListingCapacity(listingId));
    }

    @PostMapping("/requests/{id}/respond")
    public BookingRequestView respond(@PathVariable String id, @Valid @RequestBody RespondToRequest body) {
        return marketplace.respond(id, body);
    }

    @PostMapping("/requests/{id}/cancel")
    public BookingRequestView cancel(@PathVariable String id, @Valid @RequestBody CancelBookingRequest body) {
        return marketplace.cancel(id, body);
    }
}
