package in.kaamsetu.api.booking;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "booking_requests", indexes = {
        @Index(name = "idx_request_applicant", columnList = "applicant_id"),
        @Index(name = "idx_request_recipient", columnList = "recipient_id")
}, uniqueConstraints = {
        @UniqueConstraint(name = "uk_request_listing_applicant", columnNames = {"listing_id", "applicant_id"})
})
public class BookingRequest {
    @Id
    private String id;

    @Column(name = "listing_id", nullable = false)
    private String listingId;

    @Column(name = "applicant_id", nullable = false)
    private String applicantId;

    @Column(name = "applicant_name", nullable = false)
    private String applicantName;

    @Column(name = "applicant_phone", length = 20)
    private String applicantPhone;

    @Column(name = "recipient_id", nullable = false)
    private String recipientId;

    @Column(name = "recipient_name", nullable = false)
    private String recipientName;

    @Column(name = "recipient_phone", length = 20)
    private String recipientPhone;

    @Column(name = "work_description", nullable = false, length = 500)
    private String workDescription;

    @Column(nullable = false, length = 120)
    private String village;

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
    private RequestStatus status;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "cancellation_reason", length = 240)
    private String cancellationReason;

    protected BookingRequest() {
    }

    public BookingRequest(String listingId, String applicantId, String applicantName, String applicantPhone,
                          String recipientId, String recipientName, String recipientPhone, String workDescription,
                          String village, LocalDate startDate, LocalDate endDate,
                          int peopleCount, int dailyWage) {
        this.id = UUID.randomUUID().toString();
        this.listingId = listingId;
        this.applicantId = applicantId;
        this.applicantName = applicantName;
        this.applicantPhone = applicantPhone;
        this.recipientId = recipientId;
        this.recipientName = recipientName;
        this.recipientPhone = recipientPhone;
        this.workDescription = workDescription;
        this.village = village;
        this.startDate = startDate;
        this.endDate = endDate;
        this.peopleCount = peopleCount;
        this.dailyWage = dailyWage;
        this.status = RequestStatus.PENDING;
    }

    @PrePersist
    void setCreatedAt() {
        if (createdAt == null) createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getListingId() { return listingId; }
    public String getApplicantId() { return applicantId; }
    public String getApplicantName() { return applicantName; }
    public String getApplicantPhone() { return applicantPhone; }
    public String getRecipientId() { return recipientId; }
    public String getRecipientName() { return recipientName; }
    public String getRecipientPhone() { return recipientPhone; }
    public String getWorkDescription() { return workDescription; }
    public String getVillage() { return village; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public int getPeopleCount() { return peopleCount; }
    public int getDailyWage() { return dailyWage; }
    public RequestStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public String getCancellationReason() { return cancellationReason; }
    public void setStatus(RequestStatus status) { this.status = status; }
    public void setCancellationReason(String cancellationReason) { this.cancellationReason = cancellationReason; }
}
