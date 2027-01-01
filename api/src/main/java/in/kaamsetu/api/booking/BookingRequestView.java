package in.kaamsetu.api.booking;

import java.time.Instant;
import java.time.LocalDate;

public record BookingRequestView(
        String id,
        String listingId,
        String applicantId,
        String applicantName,
        String applicantPhone,
        String recipientId,
        String recipientName,
        String recipientPhone,
        String workDescription,
        String village,
        LocalDate startDate,
        LocalDate endDate,
        int peopleCount,
        int dailyWage,
        RequestStatus status,
        Instant createdAt,
        String cancellationReason
) {
    public static BookingRequestView from(BookingRequest request) {
        boolean confirmed = request.getStatus() == RequestStatus.CONFIRMED;
        return new BookingRequestView(request.getId(), request.getListingId(), request.getApplicantId(),
                request.getApplicantName(), confirmed ? request.getApplicantPhone() : null,
                request.getRecipientId(), request.getRecipientName(), confirmed ? request.getRecipientPhone() : null,
                request.getWorkDescription(), request.getVillage(), request.getStartDate(),
                request.getEndDate(), request.getPeopleCount(), request.getDailyWage(),
                request.getStatus(), request.getCreatedAt(), request.getCancellationReason());
    }
}
