package in.kaamsetu.api.listing;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "work_listings", indexes = {
        @Index(name = "idx_listing_kind_status", columnList = "kind,status"),
        @Index(name = "idx_listing_owner", columnList = "owner_id")
})
public class WorkListing {
    @Id
    private String id;

    @Column(name = "owner_id", nullable = false)
    private String ownerId;

    @Column(name = "owner_name", nullable = false)
    private String ownerName;

    @Column(name = "owner_phone", length = 20)
    private String ownerPhone;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private ListingKind kind;

    @Column(name = "work_description", nullable = false, length = 500)
    private String workDescription;

    @Column(nullable = false, length = 120)
    private String village;

    private Double latitude;
    private Double longitude;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "end_date", nullable = false)
    private LocalDate endDate;

    @Column(name = "people_count", nullable = false)
    private int peopleCount;

    @Column(name = "daily_wage", nullable = false)
    private int dailyWage;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private ListingStatus status;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected WorkListing() {
    }

    public WorkListing(String ownerId, String ownerName, ListingKind kind, String workDescription,
                       String village, Double latitude, Double longitude, LocalDate startDate,
                       LocalDate endDate, int peopleCount, int dailyWage) {
        this(ownerId, ownerName, null, kind, workDescription, village, latitude, longitude,
                startDate, endDate, peopleCount, dailyWage);
    }

    public WorkListing(String ownerId, String ownerName, String ownerPhone, ListingKind kind, String workDescription,
                       String village, Double latitude, Double longitude, LocalDate startDate,
                       LocalDate endDate, int peopleCount, int dailyWage) {
        this.id = UUID.randomUUID().toString();
        this.ownerId = ownerId;
        this.ownerName = ownerName;
        this.ownerPhone = ownerPhone;
        this.kind = kind;
        this.workDescription = workDescription;
        this.village = village;
        this.latitude = latitude;
        this.longitude = longitude;
        this.startDate = startDate;
        this.endDate = endDate;
        this.peopleCount = peopleCount;
        this.dailyWage = dailyWage;
        this.status = ListingStatus.ACTIVE;
    }

    @PrePersist
    void setCreatedAt() {
        if (createdAt == null) createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getOwnerId() { return ownerId; }
    public String getOwnerName() { return ownerName; }
    public String getOwnerPhone() { return ownerPhone; }
    public ListingKind getKind() { return kind; }
    public String getWorkDescription() { return workDescription; }
    public String getVillage() { return village; }
    public Double getLatitude() { return latitude; }
    public Double getLongitude() { return longitude; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public int getPeopleCount() { return peopleCount; }
    public int getDailyWage() { return dailyWage; }
    public ListingStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }

    public void setStatus(ListingStatus status) { this.status = status; }
}
