package in.kaamsetu.api.listing;

import in.kaamsetu.api.booking.BookingRequest;
import in.kaamsetu.api.booking.BookingRequestRepository;
import in.kaamsetu.api.booking.BookingRequestView;
import in.kaamsetu.api.booking.CancelBookingRequest;
import in.kaamsetu.api.booking.CreateBookingRequest;
import in.kaamsetu.api.booking.RequestStatus;
import in.kaamsetu.api.booking.RespondToRequest;
import in.kaamsetu.api.profile.ProfilePhotoStorage;
import jakarta.persistence.EntityNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class MarketplaceService {
    private final WorkListingRepository listings;
    private final BookingRequestRepository requests;
    private final ProfilePhotoStorage profilePhotos;

    public MarketplaceService(WorkListingRepository listings, BookingRequestRepository requests,
                              ProfilePhotoStorage profilePhotos) {
        this.listings = listings;
        this.requests = requests;
        this.profilePhotos = profilePhotos;
    }

    @Transactional(readOnly = true)
    public DiscoveryResponse discover(ListingKind kind, Double latitude, Double longitude,
                                      String work, String village, int requestedPage, int requestedSize) {
        int page = Math.max(0, requestedPage);
        int size = Math.clamp(requestedSize, 1, 100);
        String workNeedle = normalize(work);
        String villageNeedle = normalize(village);
        List<ListingView> filtered = listings.findByKindAndStatus(kind, ListingStatus.ACTIVE).stream()
                .filter(item -> item.getEndDate().isEqual(LocalDate.now()) || item.getEndDate().isAfter(LocalDate.now()))
                .filter(item -> workNeedle.isEmpty()
                        || normalize(item.getWorkDescription()).contains(workNeedle)
                        || normalize(item.getVillage()).contains(workNeedle))
                .filter(item -> villageNeedle.isEmpty() || normalize(item.getVillage()).contains(villageNeedle))
                .map(item -> ListingView.from(item,
                        distanceKm(latitude, longitude, item.getLatitude(), item.getLongitude()),
                        profilePhotos.photoUrlIfPresent(item.getOwnerId())))
                .sorted(Comparator.comparing(ListingView::distanceKm, Comparator.nullsLast(Double::compareTo))
                        .thenComparing(ListingView::createdAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();

        long total = filtered.size();
        int start = Math.min(page * size, filtered.size());
        int end = Math.min(start + size, filtered.size());
        return new DiscoveryResponse(filtered.subList(start, end), page, size, total, end < total);
    }

    @Transactional(readOnly = true)
    public List<ListingView> findMyListings(String ownerId) {
        return listings.findByOwnerId(ownerId).stream()
                .sorted(Comparator.comparing(WorkListing::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(item -> ListingView.from(item, null, profilePhotos.photoUrlIfPresent(item.getOwnerId())))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ListingView> findMatches(String listingId) {
        WorkListing source = listings.findById(listingId)
                .orElseThrow(() -> new EntityNotFoundException("Post not found."));
        ListingKind otherKind = source.getKind() == ListingKind.REQUIREMENT
                ? ListingKind.AVAILABILITY : ListingKind.REQUIREMENT;
        return listings.findByKindAndStatus(otherKind, ListingStatus.ACTIVE).stream()
                .filter(candidate -> !candidate.getOwnerId().equals(source.getOwnerId()))
                .filter(candidate -> !candidate.getEndDate().isBefore(LocalDate.now()))
                .filter(candidate -> overlaps(source.getStartDate(), source.getEndDate(), candidate.getStartDate(), candidate.getEndDate()))
                .filter(candidate -> candidate.getKind() != ListingKind.AVAILABILITY
                        || activeWorkerRequests(candidate.getOwnerId(), source.getStartDate(), source.getEndDate())
                        < workerCapacity(candidate.getOwnerId(), source.getStartDate(), source.getEndDate()))
                .sorted(Comparator.comparingDouble((WorkListing candidate) -> matchScore(source, candidate)).reversed()
                        .thenComparing(WorkListing::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .limit(50)
                .map(candidate -> ListingView.from(candidate,
                        distanceKm(source.getLatitude(), source.getLongitude(), candidate.getLatitude(), candidate.getLongitude()),
                        profilePhotos.photoUrlIfPresent(candidate.getOwnerId())))
                .toList();
    }

    private static double matchScore(WorkListing source, WorkListing candidate) {
        double score = 0;
        if (normalize(source.getVillage()).equals(normalize(candidate.getVillage()))) score += 50;
        Set<String> sourceWords = matchWords(source.getWorkDescription());
        Set<String> candidateWords = matchWords(candidate.getWorkDescription());
        if (!sourceWords.isEmpty() && !candidateWords.isEmpty()) {
            long shared = sourceWords.stream().filter(candidateWords::contains).count();
            score += 45.0 * shared / Math.max(1, Math.min(sourceWords.size(), candidateWords.size()));
        }
        long overlapDays = ChronoUnit.DAYS.between(
                source.getStartDate().isAfter(candidate.getStartDate()) ? source.getStartDate() : candidate.getStartDate(),
                source.getEndDate().isBefore(candidate.getEndDate()) ? source.getEndDate() : candidate.getEndDate()) + 1;
        score += Math.min(20, Math.max(0, overlapDays));
        Double distance = distanceKm(source.getLatitude(), source.getLongitude(), candidate.getLatitude(), candidate.getLongitude());
        if (distance != null) score += Math.max(0, 20 - distance);
        return score;
    }

    private static Set<String> matchWords(String description) {
        return java.util.Arrays.stream(normalize(description).split("[^\\p{L}\\p{N}]+"))
                .filter(word -> word.length() > 1)
                .filter(word -> !Set.of("काम", "चाहिए", "लोग", "मजदूर", "मज़दूर", "उपलब्ध", "गाँव", "गांव").contains(word))
                .collect(Collectors.toSet());
    }

    @Transactional
    public ListingView createListing(CreateListingRequest body, ListingKind kind) {
        if (body.startDate().isBefore(LocalDate.now())) {
            throw new IllegalArgumentException("काम शुरू होने की तारीख आज या उसके बाद रखें।");
        }
        if (body.startDate().isAfter(body.endDate())) {
            throw new IllegalArgumentException("The end date must be on or after the start date.");
        }
        if (ChronoUnit.DAYS.between(body.startDate(), body.endDate()) >= 90) {
            throw new IllegalArgumentException("काम की अवधि 1 से 90 दिन के बीच रखें।");
        }
        if ((body.latitude() == null) != (body.longitude() == null)) {
            throw new IllegalArgumentException("Latitude and longitude must be provided together.");
        }
        if (body.latitude() != null && (Math.abs(body.latitude()) > 90 || Math.abs(body.longitude()) > 180)) {
            throw new IllegalArgumentException("The location coordinates are outside valid ranges.");
        }
        WorkListing listing = new WorkListing(body.ownerId(), body.ownerName(), body.ownerPhone(), kind,
                body.workDescription().trim(), body.village().trim(), body.latitude(), body.longitude(),
                body.startDate(), body.endDate(), body.peopleCount(), body.dailyWage());
        return ListingView.from(listings.save(listing), null, profilePhotos.photoUrlIfPresent(listing.getOwnerId()));
    }

    @Transactional
    public BookingRequestView createRequest(CreateBookingRequest body) {
        WorkListing listing = listings.findByIdForUpdate(body.listingId())
                .orElseThrow(() -> new EntityNotFoundException("Listing not found."));
        if (listing.getStatus() != ListingStatus.ACTIVE) {
            throw new IllegalStateException("इस पोस्ट पर अब अनुरोध नहीं लिया जा रहा है।");
        }
        if (listing.getOwnerId().equals(body.applicantId())) {
            throw new IllegalArgumentException("आप अपनी ही पोस्ट पर अनुरोध नहीं भेज सकते।");
        }
        if (requests.existsByListingIdAndApplicantId(listing.getId(), body.applicantId())) {
            throw new IllegalStateException("आप इस पोस्ट पर पहले ही अनुरोध भेज चुके हैं।");
        }
        if (listing.getKind() == ListingKind.AVAILABILITY
                && requests.existsByApplicantIdAndRecipientIdAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
                body.applicantId(), listing.getOwnerId(), listing.getEndDate(), listing.getStartDate())) {
            throw new IllegalStateException("आपने इस मज़दूर से इन्हीं तारीखों के लिए पहले अनुरोध किया है।");
        }
        if (listing.getKind() == ListingKind.REQUIREMENT) {
            if (body.peopleCount() > listing.getPeopleCount()) {
                throw new IllegalArgumentException("इस काम में केवल " + listing.getPeopleCount() + " मज़दूर चाहिए।");
            }
            int capacity = workerCapacity(body.applicantId(), listing.getStartDate(), listing.getEndDate());
            int alreadyRequested = activeWorkerRequests(body.applicantId(), listing.getStartDate(), listing.getEndDate());
            if (body.peopleCount() > capacity - alreadyRequested) {
                throw new IllegalArgumentException("इन तारीखों में आपके " + capacity
                        + " मज़दूरों में से " + alreadyRequested + " पहले से अनुरोध में हैं। कम लोगों की संख्या चुनें या दूसरी तारीख का काम देखें।");
            }
        } else {
            long confirmed = requests.reservedCapacity(listing.getId(), RequestStatus.CONFIRMED);
            if (body.peopleCount() > listing.getPeopleCount() - confirmed) {
                throw new IllegalArgumentException("इस पोस्ट में अभी केवल " + Math.max(0, listing.getPeopleCount() - (int) confirmed)
                        + " मज़दूर उपलब्ध हैं।");
            }
        }

        BookingRequest request = new BookingRequest(listing.getId(), body.applicantId(), body.applicantName(), body.applicantPhone(),
                listing.getOwnerId(), listing.getOwnerName(), listing.getOwnerPhone(), listing.getWorkDescription(), listing.getVillage(),
                listing.getStartDate(), listing.getEndDate(), body.peopleCount(), listing.getDailyWage());
        return BookingRequestView.from(requests.save(request));
    }

    @Transactional(readOnly = true)
    public int availableWorkerCapacity(String userId, LocalDate startDate, LocalDate endDate) {
        return Math.max(0, workerCapacity(userId, startDate, endDate)
                - activeWorkerRequests(userId, startDate, endDate));
    }

    @Transactional(readOnly = true)
    public int remainingListingCapacity(String listingId) {
        return listings.findById(listingId)
                .filter(listing -> listing.getStatus() == ListingStatus.ACTIVE)
                .map(listing -> Math.max(0, listing.getPeopleCount()
                        - (int) requests.reservedCapacity(listing.getId(), RequestStatus.CONFIRMED)))
                .orElse(0);
    }

    @Transactional(readOnly = true)
    public List<BookingRequestView> bookingsFor(String userId) {
        return requests.findByApplicantIdOrRecipientIdOrderByCreatedAtDesc(userId, userId).stream()
                .map(BookingRequestView::from).toList();
    }

    @Transactional
    public BookingRequestView respond(String requestId, RespondToRequest body) {
        BookingRequest request = requests.findByIdForUpdate(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Request not found."));
        if (!request.getRecipientId().equals(body.actorId())) {
            throw new IllegalArgumentException("Only the other party can respond to this request.");
        }
        if (request.getStatus() != RequestStatus.PENDING) {
            throw new IllegalStateException("This request has already been answered.");
        }
        WorkListing listing = listings.findByIdForUpdate(request.getListingId()).orElse(null);
        if (body.decision() == RespondToRequest.Decision.ACCEPT) {
            if (listing == null) throw new EntityNotFoundException("यह पोस्ट अब उपलब्ध नहीं है।");
            long confirmed = requests.reservedCapacity(listing.getId(), RequestStatus.CONFIRMED);
            if (request.getPeopleCount() > listing.getPeopleCount() - confirmed) {
                throw new IllegalStateException("इस पोस्ट के सभी मज़दूर दूसरे काम के लिए पक्के हो चुके हैं।");
            }
            if (listing.getKind() == ListingKind.REQUIREMENT) {
                int capacity = workerCapacity(request.getApplicantId(), request.getStartDate(), request.getEndDate());
                int committed = activeWorkerRequests(request.getApplicantId(), request.getStartDate(), request.getEndDate());
                if (committed > capacity) {
                    throw new IllegalStateException("आपके मज़दूर इसी समय दूसरे काम में लगे हैं।");
                }
            } else {
                int capacity = workerCapacity(listing.getOwnerId(), request.getStartDate(), request.getEndDate());
                int committed = activeWorkerRequests(listing.getOwnerId(), request.getStartDate(), request.getEndDate());
                if (committed + request.getPeopleCount() > capacity) {
                    throw new IllegalStateException("आपकी टीम के मज़दूर इसी समय दूसरे काम में लगे हैं।");
                }
            }
            request.setStatus(RequestStatus.CONFIRMED);
            if (confirmed + request.getPeopleCount() >= listing.getPeopleCount()) {
                listing.setStatus(ListingStatus.FILLED);
            }
            String workerId = listing.getKind() == ListingKind.REQUIREMENT
                    ? request.getApplicantId() : listing.getOwnerId();
            closeWorkerRequestsWhenCapacityIsFull(workerId, request.getStartDate(), request.getEndDate());
        } else {
            request.setStatus(RequestStatus.DECLINED);
            reopenIfCapacityRemains(listing);
            if (listing != null && listing.getKind() == ListingKind.REQUIREMENT) {
                reopenWorkerAvailabilityListings(request.getApplicantId(), request.getStartDate(), request.getEndDate());
            }
        }
        return BookingRequestView.from(request);
    }

    @Transactional
    public BookingRequestView cancel(String requestId, CancelBookingRequest body) {
        BookingRequest request = requests.findByIdForUpdate(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Request not found."));
        if (!request.getApplicantId().equals(body.actorId()) && !request.getRecipientId().equals(body.actorId())) {
            throw new IllegalArgumentException("Only a person in this request can cancel it.");
        }
        if (request.getStatus() != RequestStatus.PENDING && request.getStatus() != RequestStatus.CONFIRMED) {
            throw new IllegalStateException("This request can no longer be cancelled.");
        }
        request.setStatus(RequestStatus.CANCELLED);
        request.setCancellationReason(body.reason().trim());
        WorkListing listing = listings.findByIdForUpdate(request.getListingId()).orElse(null);
        reopenIfCapacityRemains(listing);
        if (listing != null) {
            String workerId = listing.getKind() == ListingKind.REQUIREMENT
                    ? request.getApplicantId() : listing.getOwnerId();
            reopenWorkerAvailabilityListings(workerId, request.getStartDate(), request.getEndDate());
        }
        return BookingRequestView.from(request);
    }

    private int workerCapacity(String userId, LocalDate startDate, LocalDate endDate) {
        return listings.findByOwnerIdAndKind(userId, ListingKind.AVAILABILITY).stream()
                .filter(item -> overlaps(item.getStartDate(), item.getEndDate(), startDate, endDate))
                .mapToInt(WorkListing::getPeopleCount)
                .max().orElse(1);
    }

    private int activeWorkerRequests(String userId, LocalDate startDate, LocalDate endDate) {
        int jobRequests = requests.findByApplicantIdAndStatusIn(userId, List.of(RequestStatus.PENDING, RequestStatus.CONFIRMED)).stream()
                .filter(request -> overlaps(request.getStartDate(), request.getEndDate(), startDate, endDate))
                .filter(request -> listings.findById(request.getListingId())
                        .map(listing -> listing.getKind() == ListingKind.REQUIREMENT).orElse(false))
                .mapToInt(BookingRequest::getPeopleCount)
                .sum();
        int confirmedWorkerRequests = requests.findByRecipientIdAndStatusIn(userId, List.of(RequestStatus.CONFIRMED)).stream()
                .filter(request -> overlaps(request.getStartDate(), request.getEndDate(), startDate, endDate))
                .filter(request -> listings.findById(request.getListingId())
                        .map(listing -> listing.getKind() == ListingKind.AVAILABILITY).orElse(false))
                .mapToInt(BookingRequest::getPeopleCount)
                .sum();
        return jobRequests + confirmedWorkerRequests;
    }

    private static boolean overlaps(LocalDate leftStart, LocalDate leftEnd, LocalDate rightStart, LocalDate rightEnd) {
        return !leftStart.isAfter(rightEnd) && !rightStart.isAfter(leftEnd);
    }

    private void reopenIfCapacityRemains(WorkListing listing) {
        if (listing == null || listing.getStatus() != ListingStatus.FILLED) return;
        long confirmed = requests.reservedCapacity(listing.getId(), RequestStatus.CONFIRMED);
        if (confirmed < listing.getPeopleCount() && !listing.getEndDate().isBefore(LocalDate.now())) {
            listing.setStatus(ListingStatus.ACTIVE);
        }
    }

    private void closeWorkerRequestsWhenCapacityIsFull(String workerId, LocalDate startDate, LocalDate endDate) {
        int capacity = workerCapacity(workerId, startDate, endDate);
        if (activeWorkerRequests(workerId, startDate, endDate) < capacity) return;

        for (WorkListing availability : listings.findByOwnerIdAndKind(workerId, ListingKind.AVAILABILITY)) {
            if (!overlaps(availability.getStartDate(), availability.getEndDate(), startDate, endDate)) continue;
            if (availability.getStatus() == ListingStatus.ACTIVE) availability.setStatus(ListingStatus.FILLED);
        }
        for (BookingRequest pending : requests.findByRecipientIdAndStatusIn(workerId, List.of(RequestStatus.PENDING))) {
            if (!overlaps(pending.getStartDate(), pending.getEndDate(), startDate, endDate)) continue;
            boolean workerListing = listings.findById(pending.getListingId())
                    .map(listing -> listing.getKind() == ListingKind.AVAILABILITY).orElse(false);
            if (workerListing) {
                pending.setStatus(RequestStatus.DECLINED);
                pending.setCancellationReason("इस समय के लिए मज़दूरों का काम दूसरी जगह पक्का हो गया।");
            }
        }
        for (BookingRequest pending : requests.findByApplicantIdAndStatusIn(workerId, List.of(RequestStatus.PENDING))) {
            if (!overlaps(pending.getStartDate(), pending.getEndDate(), startDate, endDate)) continue;
            boolean jobListing = listings.findById(pending.getListingId())
                    .map(listing -> listing.getKind() == ListingKind.REQUIREMENT).orElse(false);
            if (jobListing) {
                pending.setStatus(RequestStatus.DECLINED);
                pending.setCancellationReason("आपके मज़दूरों का काम इसी समय दूसरी जगह पक्का हो गया।");
            }
        }
    }

    private void reopenWorkerAvailabilityListings(String workerId, LocalDate startDate, LocalDate endDate) {
        int capacity = workerCapacity(workerId, startDate, endDate);
        if (activeWorkerRequests(workerId, startDate, endDate) >= capacity) return;
        for (WorkListing availability : listings.findByOwnerIdAndKind(workerId, ListingKind.AVAILABILITY)) {
            if (availability.getStatus() == ListingStatus.FILLED
                    && overlaps(availability.getStartDate(), availability.getEndDate(), startDate, endDate)
                    && !availability.getEndDate().isBefore(LocalDate.now())) {
                availability.setStatus(ListingStatus.ACTIVE);
            }
        }
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim().toLowerCase();
    }

    private static Double distanceKm(Double lat1, Double lon1, Double lat2, Double lon2) {
        if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
        double earthRadiusKm = 6371.0088;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return Math.round(earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10.0) / 10.0;
    }
}
