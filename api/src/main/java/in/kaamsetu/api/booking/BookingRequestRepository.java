package in.kaamsetu.api.booking;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;

public interface BookingRequestRepository extends JpaRepository<BookingRequest, String> {
    List<BookingRequest> findByApplicantIdOrRecipientIdOrderByCreatedAtDesc(String applicantId, String recipientId);

    List<BookingRequest> findByApplicantIdAndStatusIn(String applicantId, List<RequestStatus> statuses);
    List<BookingRequest> findByRecipientIdAndStatusIn(String recipientId, List<RequestStatus> statuses);

    boolean existsByListingIdAndApplicantId(String listingId, String applicantId);

    boolean existsByApplicantIdAndRecipientIdAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
            String applicantId, String recipientId, java.time.LocalDate requestedEnd, java.time.LocalDate requestedStart);

    @Query("select coalesce(sum(request.peopleCount), 0) from BookingRequest request "
            + "where request.listingId = :listingId and request.status in :statuses")
    long reservedCapacity(@Param("listingId") String listingId, @Param("statuses") List<RequestStatus> statuses);

    @Query("select coalesce(sum(request.peopleCount), 0) from BookingRequest request "
            + "where request.listingId = :listingId and request.status = :status")
    long reservedCapacity(@Param("listingId") String listingId, @Param("status") RequestStatus status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select request from BookingRequest request where request.id = :id")
    Optional<BookingRequest> findByIdForUpdate(@Param("id") String id);
}
