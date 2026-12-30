package com.circleup.user_service.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;

/**
 * Database-mapped representation of one user profile row.
 *
 * Persistence notes:
 * - The table and column names match Flyway migration
 *   V1__create_users_table.sql exactly (user_id, full_name, email, bio,
 *   profile_image), which is required because Hibernate runs in
 *   ddl-auto=validate mode.
 * - This class is internal to the service. Controllers exchange DTOs only.
 */
@Entity
@Table(name = "users", schema = "user_service")
public class User {

    @Id
    private String userId;

    private String fullName;
    private String email;
    private String bio;
    private String profileImage;
    private LocalDate dateOfBirth;

    @Enumerated(EnumType.STRING)
    private AccountType accountType;

    /** Public constructor used by application code when creating profiles. */
    public User() {
        // JPA requires a no-argument constructor; it is also convenient for
        // building new instances before saving them.
    }

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public String getFullName() {
        return fullName;
    }

    public void setFullName(String fullName) {
        this.fullName = fullName;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getBio() {
        return bio;
    }

    public void setBio(String bio) {
        this.bio = bio;
    }

    public String getProfileImage() {
        return profileImage;
    }

    public void setProfileImage(String profileImage) {
        this.profileImage = profileImage;
    }

    public LocalDate getDateOfBirth() {
        return dateOfBirth;
    }

    public void setDateOfBirth(LocalDate dateOfBirth) {
        this.dateOfBirth = dateOfBirth;
    }

    public AccountType getAccountType() {
        return accountType;
    }

    public void setAccountType(AccountType accountType) {
        this.accountType = accountType;
    }
}
