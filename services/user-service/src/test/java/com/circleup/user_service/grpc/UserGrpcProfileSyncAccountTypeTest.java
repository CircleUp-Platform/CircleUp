package com.circleup.user_service.grpc;

import com.circleup.grpc.user.v1.SyncUserProfileRequest;
import com.circleup.grpc.user.v1.SyncUserProfileResponse;
import com.circleup.user_service.dto.UserCreateRequestDTO;
import com.circleup.user_service.entity.AccountType;
import com.circleup.user_service.entity.User;
import com.circleup.user_service.exception.UserAlreadyExistsException;
import com.circleup.user_service.repository.UserRepository;
import com.circleup.user_service.service.UserService;
import io.grpc.stub.StreamObserver;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class UserGrpcProfileSyncAccountTypeTest {

    @Test
    void syncUserProfileCreatesProfileWithMinorAccountType() {
        UserRepository userRepo = mock(UserRepository.class);
        UserService userService = mock(UserService.class);
        UserGrpcService grpcService = new UserGrpcService(userRepo, userService);

        UUID userId = UUID.randomUUID();
        RecordingObserver observer = new RecordingObserver();

        grpcService.syncUserProfile(
                SyncUserProfileRequest.newBuilder()
                        .setUserId(userId.toString())
                        .setFullName("Young Member")
                        .setEmail("minor@circleup.test")
                        .setAccountType("MINOR")
                        .build(),
                observer
        );

        assertTrue(observer.completed);
        assertTrue(observer.value.getCreated());
        verify(userService).createUserWithAccountType(
                eq(userId.toString()),
                any(UserCreateRequestDTO.class),
                eq(AccountType.MINOR)
        );
    }

    @Test
    void syncUserProfileIsIdempotentAndBackfillsNullAccountType() {
        UserRepository userRepo = mock(UserRepository.class);
        UserService userService = mock(UserService.class);
        UserGrpcService grpcService = new UserGrpcService(userRepo, userService);

        UUID userId = UUID.randomUUID();
        when(userService.createUserWithAccountType(
                eq(userId.toString()),
                any(UserCreateRequestDTO.class),
                eq(AccountType.MAJOR)))
                .thenThrow(new UserAlreadyExistsException(userId.toString()));

        RecordingObserver observer = new RecordingObserver();
        grpcService.syncUserProfile(
                SyncUserProfileRequest.newBuilder()
                        .setUserId(userId.toString())
                        .setFullName("Existing Member")
                        .setEmail("major@circleup.test")
                        .setAccountType("MAJOR")
                        .build(),
                observer
        );

        assertTrue(observer.completed);
        assertFalse(observer.value.getCreated());
        verify(userService).syncAccountTypeIfPresent(userId.toString(), AccountType.MAJOR);
    }

    @Test
    void syncAccountTypeNeverOverwritesValidValueWithNullAndPreservesDobDerivedType() {
        UserRepository userRepo = mock(UserRepository.class);
        UserService userService = new UserService(userRepo);

        UUID id = UUID.randomUUID();
        User existing = new User();
        existing.setUserId(id.toString());
        existing.setAccountType(AccountType.MINOR);

        // Null incoming must be ignored
        userService.syncAccountTypeIfPresent(id.toString(), null);
        assertEquals(AccountType.MINOR, existing.getAccountType());
        verify(userRepo, never()).save(any());

        // Local DOB present must prevent overriding
        existing.setDateOfBirth(LocalDate.now().minusYears(16));
        when(userRepo.findById(id.toString())).thenReturn(Optional.of(existing));
        userService.syncAccountTypeIfPresent(id.toString(), AccountType.MAJOR);
        assertEquals(AccountType.MINOR, existing.getAccountType());
        verify(userRepo, never()).save(any());

        // No DOB and valid incoming updates null -> MAJOR
        existing.setDateOfBirth(null);
        existing.setAccountType(null);
        userService.syncAccountTypeIfPresent(id.toString(), AccountType.MAJOR);
        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepo).save(captor.capture());
        assertEquals(AccountType.MAJOR, captor.getValue().getAccountType());
    }

    private static final class RecordingObserver implements StreamObserver<SyncUserProfileResponse> {
        SyncUserProfileResponse value;
        boolean completed;

        @Override
        public void onNext(SyncUserProfileResponse value) {
            this.value = value;
        }

        @Override
        public void onError(Throwable t) {
            throw new AssertionError("Unexpected gRPC error: " + t.getMessage(), t);
        }

        @Override
        public void onCompleted() {
            this.completed = true;
        }
    }
}
