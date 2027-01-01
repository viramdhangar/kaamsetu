package in.kaamsetu.api.listing;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import jakarta.persistence.LockModeType;

public interface WorkListingRepository extends JpaRepository<WorkListing, String> {
    List<WorkListing> findByKindAndStatus(ListingKind kind, ListingStatus status);
    List<WorkListing> findByStatusAndCreatedAtBefore(ListingStatus status, Instant createdAt);
    List<WorkListing> findByOwnerIdAndStatus(String ownerId, ListingStatus status);
    List<WorkListing> findByOwnerIdAndKind(String ownerId, ListingKind kind);
    List<WorkListing> findByOwnerId(String ownerId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select listing from WorkListing listing where listing.id = :id")
    Optional<WorkListing> findByIdForUpdate(@Param("id") String id);
}
